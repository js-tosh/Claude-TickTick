package com.family.tasks;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.common.model.DownloadConditions;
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
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Handwriting to text, on the phone (Google ML Kit digital ink recognition).
 * Each language needs its recognition model, downloaded once (about 20 MB);
 * after that it works offline. The app sends a page cut into lines of writing
 * (see src/lib/ink.ts) and gets one line of text back for each.
 */
@CapacitorPlugin(name = "Handwriting")
public class HandwritingPlugin extends Plugin {

    /** Language tags to try, best first: the one asked for, then others of the same language. */
    private static String[] candidates(String tag) {
        String lang = tag.split("[-_]")[0].toLowerCase();
        if ("es".equals(lang)) return new String[] { tag, "es-ES", "es-MX", "es-419", "es" };
        if ("en".equals(lang)) return new String[] { tag, "en-US", "en-GB", "en" };
        return new String[] { tag, lang };
    }

    private static DigitalInkRecognitionModel model(String tag) {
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

    /** { downloaded: boolean } for the language's model. */
    @PluginMethod
    public void modelStatus(PluginCall call) {
        DigitalInkRecognitionModel model = model(call.getString("language"));
        if (model == null) {
            call.reject("There is no handwriting recognition for this language", "NO_MODEL");
            return;
        }
        RemoteModelManager.getInstance()
            .isModelDownloaded(model)
            .addOnSuccessListener(downloaded -> {
                JSObject out = new JSObject();
                out.put("downloaded", Boolean.TRUE.equals(downloaded));
                call.resolve(out);
            })
            .addOnFailureListener(e -> call.reject("Could not check the handwriting language pack: " + e.getMessage()));
    }

    /** Download the language's model (needs the internet once). */
    @PluginMethod
    public void downloadModel(PluginCall call) {
        DigitalInkRecognitionModel model = model(call.getString("language"));
        if (model == null) {
            call.reject("There is no handwriting recognition for this language", "NO_MODEL");
            return;
        }
        RemoteModelManager.getInstance()
            .download(model, new DownloadConditions.Builder().build())
            .addOnSuccessListener(done -> call.resolve())
            .addOnFailureListener(e -> call.reject("Could not download the handwriting language pack: " + e.getMessage(), "DOWNLOAD_FAILED"));
    }

    /** Remove a downloaded model to free its space. */
    @PluginMethod
    public void deleteModel(PluginCall call) {
        DigitalInkRecognitionModel model = model(call.getString("language"));
        if (model == null) {
            call.resolve();
            return;
        }
        RemoteModelManager.getInstance()
            .deleteDownloadedModel(model)
            .addOnSuccessListener(done -> call.resolve())
            .addOnFailureListener(e -> call.reject("Could not remove the language pack: " + e.getMessage()));
    }

    /**
     * lines: [{ strokes: [[x, y, t, x, y, t, …], …], width, height }, …], top to bottom.
     * Resolves { texts: [one string per line] }.
     */
    @PluginMethod
    public void recognize(PluginCall call) {
        DigitalInkRecognitionModel model = model(call.getString("language"));
        if (model == null) {
            call.reject("There is no handwriting recognition for this language", "NO_MODEL");
            return;
        }
        JSArray lines = call.getArray("lines");
        List<Ink> inks = new ArrayList<>();
        List<WritingArea> areas = new ArrayList<>();
        try {
            for (int i = 0; lines != null && i < lines.length(); i++) {
                JSONObject line = lines.getJSONObject(i);
                JSONArray strokes = line.getJSONArray("strokes");
                Ink.Builder ink = Ink.builder();
                for (int s = 0; s < strokes.length(); s++) {
                    JSONArray pts = strokes.getJSONArray(s);
                    if (pts.length() < 3) continue;
                    Ink.Stroke.Builder stroke = Ink.Stroke.builder();
                    for (int p = 0; p + 2 < pts.length(); p += 3) {
                        stroke.addPoint(Ink.Point.create((float) pts.getDouble(p), (float) pts.getDouble(p + 1), pts.getLong(p + 2)));
                    }
                    ink.addStroke(stroke.build());
                }
                inks.add(ink.build());
                areas.add(new WritingArea((float) line.optDouble("width", 1000), (float) line.optDouble("height", 100)));
            }
        } catch (Exception e) {
            call.reject("The handwriting could not be read: " + e.getMessage());
            return;
        }
        DigitalInkRecognizer recognizer = DigitalInkRecognition.getClient(DigitalInkRecognizerOptions.builder(model).build());
        recognizeFrom(recognizer, inks, areas, 0, new ArrayList<>(), call);
    }

    /** One line after another; each line is given the end of the one before, which helps with words split across lines. */
    private void recognizeFrom(DigitalInkRecognizer recognizer, List<Ink> inks, List<WritingArea> areas, int index, List<String> texts, PluginCall call) {
        if (index >= inks.size()) {
            recognizer.close();
            JSArray out = new JSArray();
            for (String t : texts) out.put(t);
            JSObject result = new JSObject();
            result.put("texts", out);
            call.resolve(result);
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
                recognizeFrom(recognizer, inks, areas, index + 1, texts, call);
            })
            .addOnFailureListener(e -> {
                recognizer.close();
                String code = e.getMessage() != null && e.getMessage().toLowerCase().contains("download") ? "NOT_DOWNLOADED" : "FAILED";
                call.reject("The handwriting could not be read: " + e.getMessage(), code);
            });
    }
}
