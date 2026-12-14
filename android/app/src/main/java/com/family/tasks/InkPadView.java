package com.family.tasks;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.os.SystemClock;
import android.view.MotionEvent;
import android.view.View;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The writing pad of the handwriting popup (QuickAddActivity in ink mode).
 * Strokes are kept in page units, 1000 wide, exactly like the app's
 * handwriting pages (src/lib/ink.ts), so the app can show, edit and read them.
 * A stylus's pressure sets the line width; once a stylus has touched the pad,
 * fingers no longer draw (so a hand can rest on the screen).
 */
final class InkPadView extends View {

    static final float PAGE_W = 1000f;
    static final float FIRST_RULE = 130f;
    static final float RULE_GAP = 72f;
    static final String INK = "#1f2329";
    private static final float PEN_SIZE = 5f;
    private static final float ERASER_RADIUS = 14f;

    /** One stroke: x, y, pressure, t for each point, in page units. */
    static final class Stroke {
        final int color;
        final float size;
        float[] pts = new float[64];
        int n; // floats used

        Stroke(int color, float size) {
            this.color = color;
            this.size = size;
        }

        void add(float x, float y, float p, float t) {
            if (n + 4 > pts.length) {
                float[] more = new float[pts.length * 2];
                System.arraycopy(pts, 0, more, 0, n);
                pts = more;
            }
            pts[n++] = x;
            pts[n++] = y;
            pts[n++] = p;
            pts[n++] = t;
        }

        int count() {
            return n / 4;
        }
    }

    interface Listener {
        void onInkChanged();
    }

    private final List<Stroke> strokes = new ArrayList<>();
    private final List<List<Stroke>> undo = new ArrayList<>();
    private Stroke current;
    private int activePointer = -1;
    private boolean erasing;
    private List<Stroke> beforeErase;
    private boolean eraserMode;
    private boolean stylusSeen;
    private boolean fingersDraw = true;
    private final long t0 = SystemClock.uptimeMillis();
    private float scale = 1f;
    private float pageH = 700f;
    private Bitmap base;
    private final Paint ink = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint paper = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint rule = new Paint();
    private final Paint hint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final float radius;
    private String placeholder = "";
    private Listener listener;

    InkPadView(Context c) {
        super(c);
        float d = c.getResources().getDisplayMetrics().density;
        radius = 12 * d;
        ink.setStyle(Paint.Style.STROKE);
        ink.setStrokeCap(Paint.Cap.ROUND);
        ink.setStrokeJoin(Paint.Join.ROUND);
        paper.setColor(Color.WHITE);
        rule.setColor(Color.parseColor("#dbe3ec"));
        hint.setColor(Color.parseColor("#9aa4ae"));
        hint.setTextSize(16 * c.getResources().getDisplayMetrics().scaledDensity);
        setFocusable(true);
    }

    void setListener(Listener l) {
        listener = l;
    }

    void setPlaceholder(String s) {
        placeholder = s;
        invalidate();
    }

    void setEraser(boolean on) {
        eraserMode = on;
    }

    boolean isEraser() {
        return eraserMode;
    }

    boolean isEmpty() {
        return strokes.isEmpty();
    }

    boolean canUndo() {
        return !undo.isEmpty();
    }

    boolean stylusSeen() {
        return stylusSeen;
    }

    void setFingersDraw(boolean on) {
        fingersDraw = on;
    }

    boolean fingersDraw() {
        return fingersDraw;
    }

    void undo() {
        if (undo.isEmpty()) return;
        strokes.clear();
        strokes.addAll(undo.remove(undo.size() - 1));
        rebuild();
        changed();
    }

    void clear() {
        if (strokes.isEmpty()) return;
        pushUndo();
        strokes.clear();
        rebuild();
        changed();
    }

    private void pushUndo() {
        undo.add(new ArrayList<>(strokes));
        if (undo.size() > 100) undo.remove(0);
    }

    private void changed() {
        if (listener != null) listener.onInkChanged();
    }

    // ---- Drawing ---------------------------------------------------------------------------------

    @Override
    protected void onSizeChanged(int w, int h, int ow, int oh) {
        super.onSizeChanged(w, h, ow, oh);
        if (w <= 0 || h <= 0) return;
        scale = w / PAGE_W;
        pageH = h / scale;
        rebuild();
    }

    private static float widthAt(Stroke s, float pressure) {
        return s.size * (0.35f + 1.3f * pressure);
    }

    private static void drawPaper(Canvas c, float w, float h, float scale, Paint paper, Paint rule) {
        c.drawRect(0, 0, w, h, paper);
        rule.setStrokeWidth(Math.max(1f, 1.5f * scale));
        for (float y = FIRST_RULE; y < h / scale - 30; y += RULE_GAP) {
            float yy = Math.round(y * scale) + 0.5f;
            c.drawLine(0, yy, w, yy, rule);
        }
    }

    private static void drawStroke(Canvas c, Stroke s, float scale, Paint ink) {
        int count = s.count();
        if (count == 0) return;
        ink.setColor(s.color);
        float[] p = s.pts;
        if (count == 1) {
            ink.setStyle(Paint.Style.FILL);
            c.drawCircle(p[0] * scale, p[1] * scale, widthAt(s, p[2]) * scale / 2f, ink);
            ink.setStyle(Paint.Style.STROKE);
            return;
        }
        for (int i = 1; i < count; i++) {
            int a = (i - 1) * 4;
            int b = i * 4;
            ink.setStrokeWidth(Math.max(0.6f, (widthAt(s, p[a + 2]) + widthAt(s, p[b + 2])) / 2f * scale));
            c.drawLine(p[a] * scale, p[a + 1] * scale, p[b] * scale, p[b + 1] * scale, ink);
        }
    }

    /** Paper and every finished stroke, drawn once; the stroke being written is drawn over it. */
    private void rebuild() {
        int w = getWidth();
        int h = getHeight();
        if (w <= 0 || h <= 0) return;
        if (base == null || base.getWidth() != w || base.getHeight() != h) {
            base = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        }
        Canvas c = new Canvas(base);
        drawPaper(c, w, h, scale, paper, rule);
        for (Stroke s : strokes) drawStroke(c, s, scale, ink);
        invalidate();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        int w = getWidth();
        int h = getHeight();
        Path clip = new Path();
        clip.addRoundRect(new RectF(0, 0, w, h), radius, radius, Path.Direction.CW);
        canvas.save();
        canvas.clipPath(clip);
        if (base != null) canvas.drawBitmap(base, 0, 0, null);
        if (current != null) drawStroke(canvas, current, scale, ink);
        if (strokes.isEmpty() && current == null && !placeholder.isEmpty()) {
            canvas.drawText(placeholder, 20 * scale * 2, (FIRST_RULE - 16) * scale, hint);
        }
        canvas.restore();
    }

    // ---- Touch -----------------------------------------------------------------------------------

    private float pressureOf(MotionEvent e, int i, int h) {
        int tool = e.getToolType(i);
        if (tool != MotionEvent.TOOL_TYPE_STYLUS && tool != MotionEvent.TOOL_TYPE_ERASER) return 0.5f;
        float p = h < 0 ? e.getPressure(i) : e.getHistoricalPressure(i, h);
        return Math.max(0.05f, Math.min(1f, p));
    }

    private float now() {
        return SystemClock.uptimeMillis() - t0;
    }

    private void addPoint(float x, float y, float p) {
        float px = x / scale;
        float py = y / scale;
        int n = current.n;
        if (n >= 4) {
            float dx = px - current.pts[n - 4];
            float dy = py - current.pts[n - 3];
            if (dx * dx + dy * dy < 0.64f) return;
        }
        current.add(px, py, p, now());
    }

    private void eraseAt(float x, float y) {
        float px = x / scale;
        float py = y / scale;
        boolean any = false;
        for (int i = strokes.size() - 1; i >= 0; i--) {
            if (touches(strokes.get(i), px, py)) {
                strokes.remove(i);
                any = true;
            }
        }
        if (any) rebuild();
    }

    private static boolean touches(Stroke s, float x, float y) {
        float reach = ERASER_RADIUS + widthAt(s, 1f) / 2f;
        float[] p = s.pts;
        if (s.count() == 1) return Math.hypot(x - p[0], y - p[1]) <= reach;
        for (int i = 4; i < s.n; i += 4) {
            float ax = p[i - 4];
            float ay = p[i - 3];
            float bx = p[i];
            float by = p[i + 1];
            float dx = bx - ax;
            float dy = by - ay;
            float len = dx * dx + dy * dy;
            float t = len == 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len));
            if (Math.hypot(x - (ax + t * dx), y - (ay + t * dy)) <= reach) return true;
        }
        return false;
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        int action = e.getActionMasked();
        int index = e.getActionIndex();
        switch (action) {
            case MotionEvent.ACTION_DOWN:
            case MotionEvent.ACTION_POINTER_DOWN: {
                if (activePointer != -1) return true; // one pen at a time
                int tool = e.getToolType(index);
                if (tool == MotionEvent.TOOL_TYPE_STYLUS || tool == MotionEvent.TOOL_TYPE_ERASER) {
                    if (!stylusSeen) {
                        stylusSeen = true;
                        fingersDraw = false;
                        changed();
                    }
                } else if (tool == MotionEvent.TOOL_TYPE_FINGER && !fingersDraw) {
                    return true; // a resting palm
                }
                activePointer = e.getPointerId(index);
                if (getParent() != null) getParent().requestDisallowInterceptTouchEvent(true);
                boolean stylusButton = tool == MotionEvent.TOOL_TYPE_STYLUS && (e.getButtonState() & MotionEvent.BUTTON_STYLUS_PRIMARY) != 0;
                erasing = eraserMode || tool == MotionEvent.TOOL_TYPE_ERASER || stylusButton;
                if (erasing) {
                    beforeErase = new ArrayList<>(strokes);
                    eraseAt(e.getX(index), e.getY(index));
                } else {
                    current = new Stroke(Color.parseColor(INK), PEN_SIZE);
                    current.add(e.getX(index) / scale, e.getY(index) / scale, pressureOf(e, index, -1), now());
                    invalidate();
                }
                return true;
            }
            case MotionEvent.ACTION_MOVE: {
                int i = e.findPointerIndex(activePointer);
                if (i < 0) return true;
                for (int h = 0; h < e.getHistorySize(); h++) {
                    if (erasing) eraseAt(e.getHistoricalX(i, h), e.getHistoricalY(i, h));
                    else addPoint(e.getHistoricalX(i, h), e.getHistoricalY(i, h), pressureOf(e, i, h));
                }
                if (erasing) eraseAt(e.getX(i), e.getY(i));
                else addPoint(e.getX(i), e.getY(i), pressureOf(e, i, -1));
                invalidate();
                return true;
            }
            case MotionEvent.ACTION_POINTER_UP:
                if (e.getPointerId(index) != activePointer) return true;
                finishStroke();
                return true;
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
                finishStroke();
                return true;
            default:
                return true;
        }
    }

    private void finishStroke() {
        activePointer = -1;
        if (erasing) {
            erasing = false;
            if (beforeErase != null && beforeErase.size() != strokes.size()) {
                undo.add(beforeErase);
                if (undo.size() > 100) undo.remove(0);
                changed();
            }
            beforeErase = null;
            return;
        }
        Stroke s = current;
        current = null;
        if (s == null || s.count() == 0) return;
        pushUndo();
        strokes.add(s);
        if (base != null) drawStroke(new Canvas(base), s, scale, ink);
        invalidate();
        changed();
    }

    // ---- What is handed to the app -----------------------------------------------------------------

    float pageHeight() {
        return Math.round(pageH);
    }

    List<Stroke> strokes() {
        return new ArrayList<>(strokes);
    }

    /** The page as the app stores it (an InkDoc in src/lib/ink.ts). */
    JSONObject toJson() throws Exception {
        JSONObject doc = new JSONObject();
        doc.put("v", 1);
        doc.put("width", (int) PAGE_W);
        doc.put("height", (int) pageHeight());
        doc.put("lined", true);
        JSONArray list = new JSONArray();
        for (Stroke s : strokes) {
            JSONObject o = new JSONObject();
            o.put("tool", "pen");
            o.put("color", INK);
            o.put("size", (double) s.size);
            JSONArray pts = new JSONArray();
            for (int i = 0; i < s.n; i += 4) {
                pts.put(round(s.pts[i], 10));
                pts.put(round(s.pts[i + 1], 10));
                pts.put(round(s.pts[i + 2], 100));
                pts.put((long) Math.round(s.pts[i + 3]));
            }
            o.put("points", pts);
            list.put(o);
        }
        doc.put("strokes", list);
        return doc;
    }

    private static double round(float v, int by) {
        return Math.round(v * by) / (double) by;
    }

    /** The page as a picture, one pixel per page unit (what the app shows as the attachment). */
    void writePng(OutputStream out) throws IOException {
        int w = (int) PAGE_W;
        int h = (int) pageHeight();
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        Paint p = new Paint(paper);
        Paint r = new Paint(rule);
        drawPaper(c, w, h, 1f, p, r);
        Paint i = new Paint(ink);
        for (Stroke s : strokes) drawStroke(c, s, 1f, i);
        bmp.compress(Bitmap.CompressFormat.PNG, 100, out);
        bmp.recycle();
    }

    static void closeQuietly(FileOutputStream f) {
        try {
            if (f != null) f.close();
        } catch (IOException ignored) {}
    }
}
