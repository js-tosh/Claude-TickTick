package com.family.tasks;

import android.os.Handler;
import android.os.Looper;
import com.google.mlkit.common.model.RemoteModelManager;
import com.google.mlkit.vision.digitalink.DigitalInkRecognition;
import com.google.mlkit.vision.digitalink.DigitalInkRecognitionModel;
import com.google.mlkit.vision.digitalink.DigitalInkRecognitionModelIdentifier;
import com.google.mlkit.vision.digitalink.DigitalInkRecognizer;
import com.google.mlkit.vision.digitalink.DigitalInkRecognizerOptions;
import com.google.mlkit.vision.digitalink.Ink;
import com.google.mlkit.vision.digitalink.RecognitionCandidate;
import com.google.mlkit.vision.digitalink.RecognitionContext;
import com.google.mlkit.vision.digitalink.WritingArea;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Reading handwriting on the phone (Google ML Kit digital ink recognition),
 * for HandwritingPlugin (the app's "To text") and the handwriting popup.
 */
final class InkRecognizer {

    private InkRecognizer() {}

    /** One line of writing: strokes as x, y, t triples, measured from the line's top. */
    static final class Line {
        final List<float[]> strokes = new ArrayList<>();
        float width = 1000;
        float height = 100;
    }

    interface Done {
        /** texts: one per line; error: why it failed (texts is then null). */
        void done(List<String> texts, Exception error);
    }

    /** Language tags to try, best first: the one asked for, then others of the same language. */
    private static String[] candidates(String tag) {
        String lang = tag.split("[-_]")[0].toLowerCase();
        if ("es".equals(lang)) return new String[] { tag, "es-ES", "es-MX", "es-419", "es" };
        if ("en".equals(lang)) return new String[] { tag, "en-US", "en-GB", "en" };
        return new String[] { tag, lang };
    }

    static DigitalInkRecognitionModel model(String tag) {
        if (tag == null || tag.isEmpty()) return null;
        for (String t : candidates(tag)) {
            try {
                DigitalInkRecognitionModelIdentifier id = DigitalInkRecognitionModelIdentifier.fromLanguageTag(t);
                if (id != null) return DigitalInkRecognitionModel.builder(id).build();
            } catch (Exception ignored) {
                // Not a tag the recognizer knows; try the next one.
            }
        }
        return null;
    }

    /** Read the lines, one after another (each is given the end of the one before). */
    static void recognize(DigitalInkRecognitionModel model, List<Line> lines, Done done) {
        List<Ink> inks = new ArrayList<>();
        List<WritingArea> areas = new ArrayList<>();
        for (Line line : lines) {
            Ink.Builder ink = Ink.builder();
            for (float[] pts : line.strokes) {
                if (pts.length < 3) continue;
                Ink.Stroke.Builder stroke = Ink.Stroke.builder();
                for (int p = 0; p + 2 < pts.length; p += 3) stroke.addPoint(Ink.Point.create(pts[p], pts[p + 1], (long) pts[p + 2]));
                ink.addStroke(stroke.build());
            }
            inks.add(ink.build());
            areas.add(new WritingArea(line.width, line.height));
        }
        DigitalInkRecognizer recognizer = DigitalInkRecognition.getClient(DigitalInkRecognizerOptions.builder(model).build());
        next(recognizer, inks, areas, 0, new ArrayList<>(), done);
    }

    private static void next(DigitalInkRecognizer recognizer, List<Ink> inks, List<WritingArea> areas, int index, List<String> texts, Done done) {
        if (index >= inks.size()) {
            recognizer.close();
            done.done(texts, null);
            return;
        }
        String before = texts.isEmpty() ? "" : texts.get(texts.size() - 1);
        if (before.length() > 20) before = before.substring(before.length() - 20);
        RecognitionContext context = RecognitionContext.builder().setPreContext(before).setWritingArea(areas.get(index)).build();
        recognizer
            .recognize(inks.get(index), context)
            .addOnSuccessListener(result -> {
                List<RecognitionCandidate> found = result.getCandidates();
                texts.add(found.isEmpty() ? "" : found.get(0).getText());
                next(recognizer, inks, areas, index + 1, texts, done);
            })
            .addOnFailureListener(e -> {
                recognizer.close();
                done.done(null, e);
            });
    }

    /**
     * Read the lines if the language's pack is already on the phone (nothing is
     * downloaded here). Calls back on the main thread with the texts, or null when
     * it can't (no pack, an error, or it took longer than timeoutMs).
     */
    static void readIfReady(String tag, List<Line> lines, long timeoutMs, Done done) {
        DigitalInkRecognitionModel model = model(tag);
        if (model == null || lines.isEmpty()) {
            done.done(null, null);
            return;
        }
        Handler main = new Handler(Looper.getMainLooper());
        AtomicBoolean finished = new AtomicBoolean(false);
        Done once = (texts, error) -> {
            if (finished.compareAndSet(false, true)) main.post(() -> done.done(texts, error));
        };
        main.postDelayed(() -> once.done(null, null), timeoutMs);
        try {
            RemoteModelManager.getInstance()
                .isModelDownloaded(model)
                .addOnSuccessListener(ok -> {
                    if (Boolean.TRUE.equals(ok)) recognize(model, lines, once);
                    else once.done(null, null);
                })
                .addOnFailureListener(e -> once.done(null, e));
        } catch (Exception e) {
            once.done(null, e);
        }
    }

    // ---- Lines of writing (the same rules as splitIntoLines in src/lib/ink.ts) ----------------------

    private static final class Item {
        final float[] pts; // x, y, p, t
        final int n;
        final int order;
        final float minY;
        final float maxY;

        Item(InkPadView.Stroke s, int order) {
            this.pts = s.pts;
            this.n = s.n;
            this.order = order;
            float lo = Float.MAX_VALUE;
            float hi = -Float.MAX_VALUE;
            for (int i = 1; i < s.n; i += 4) {
                lo = Math.min(lo, s.pts[i]);
                hi = Math.max(hi, s.pts[i]);
            }
            minY = lo;
            maxY = hi;
        }

        float height() {
            return maxY - minY;
        }
    }

    private static final class Group {
        float top;
        float bottom;
        final List<Item> items = new ArrayList<>();

        Group(Item it) {
            top = it.minY;
            bottom = it.maxY;
            items.add(it);
        }

        void add(Item it) {
            items.add(it);
            top = Math.min(top, it.minY);
            bottom = Math.max(bottom, it.maxY);
        }

        void addAll(Group g) {
            for (Item it : g.items) add(it);
        }
    }

    /** A page's strokes as lines of writing, top to bottom, ready for recognize(). */
    static List<Line> lines(List<InkPadView.Stroke> strokes, float width) {
        List<Item> items = new ArrayList<>();
        for (int i = 0; i < strokes.size(); i++) if (strokes.get(i).n >= 4) items.add(new Item(strokes.get(i), i));
        List<Line> out = new ArrayList<>();
        if (items.isEmpty()) return out;

        List<Float> heights = new ArrayList<>();
        for (Item it : items) if (it.height() > 4) heights.add(it.height());
        Collections.sort(heights);
        float typical = Math.max(18f, heights.isEmpty() ? 24f : heights.get(heights.size() / 2));

        List<Group> groups = new ArrayList<>();
        for (Item it : items) {
            float cy = (it.minY + it.maxY) / 2f;
            Group best = null;
            float bestDist = Float.MAX_VALUE;
            for (Group g : groups) {
                if (cy < g.top - typical * 0.3f || cy > g.bottom + typical * 0.3f) continue;
                float d = Math.abs(cy - (g.top + g.bottom) / 2f);
                if (d < bestDist) {
                    best = g;
                    bestDist = d;
                }
            }
            if (best != null) best.add(it);
            else groups.add(new Group(it));
        }

        Collections.sort(groups, (a, b) -> Float.compare(a.top, b.top));
        List<Group> merged = new ArrayList<>();
        for (Group g : groups) {
            Group last = merged.isEmpty() ? null : merged.get(merged.size() - 1);
            float overlap = last == null ? -1 : Math.min(last.bottom, g.bottom) - Math.max(last.top, g.top);
            if (last != null && overlap > 0.5f * Math.min(last.bottom - last.top, g.bottom - g.top)) last.addAll(g);
            else merged.add(g);
        }

        List<Group> real = new ArrayList<>();
        List<Group> small = new ArrayList<>();
        for (Group g : merged) {
            boolean allSmall = true;
            for (Item it : g.items) if (it.height() >= typical * 0.6f) allSmall = false;
            if (g.bottom - g.top < typical * 0.6f && allSmall) small.add(g);
            else real.add(g);
        }
        if (real.isEmpty()) real = merged;
        else {
            for (Group g : small) {
                float cy = (g.top + g.bottom) / 2f;
                Group target = real.get(0);
                float best = Float.MAX_VALUE;
                for (Group r : real) {
                    float d = cy < r.top ? r.top - cy : cy > r.bottom ? (cy - r.bottom) * 1.5f : 0;
                    if (d < best) {
                        best = d;
                        target = r;
                    }
                }
                target.addAll(g);
            }
        }
        Collections.sort(real, (a, b) -> Float.compare(a.top, b.top));

        for (Group g : real) {
            Collections.sort(g.items, (a, b) -> Integer.compare(a.order, b.order));
            Line line = new Line();
            float top = g.top - 10;
            line.width = width;
            line.height = Math.max(40f, g.bottom - g.top + 20);
            for (Item it : g.items) {
                float[] triples = new float[(it.n / 4) * 3];
                for (int i = 0, j = 0; i < it.n; i += 4, j += 3) {
                    triples[j] = it.pts[i];
                    triples[j + 1] = it.pts[i + 1] - top;
                    triples[j + 2] = it.pts[i + 3];
                }
                line.strokes.add(triples);
            }
            out.add(line);
        }
        return out;
    }
}
