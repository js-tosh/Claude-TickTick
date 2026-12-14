package com.family.tasks;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.common.model.DownloadConditions;
import com.google.mlkit.common.model.RemoteModelManager;
import com.google.mlkit.vision.digitalink.DigitalInkRecognitionModel;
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

    private static DigitalInkRecognitionModel model(String tag) {
        return InkRecognizer.model(tag);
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
        List<InkRecognizer.Line> parsed = new ArrayList<>();
        try {
            for (int i = 0; lines != null && i < lines.length(); i++) {
                JSONObject o = lines.getJSONObject(i);
                JSONArray strokes = o.getJSONArray("strokes");
                InkRecognizer.Line line = new InkRecognizer.Line();
                line.width = (float) o.optDouble("width", 1000);
                line.height = (float) o.optDouble("height", 100);
                for (int s = 0; s < strokes.length(); s++) {
                    JSONArray pts = strokes.getJSONArray(s);
                    float[] triples = new float[pts.length() - pts.length() % 3];
                    for (int p = 0; p < triples.length; p++) triples[p] = (float) pts.getDouble(p);
                    line.strokes.add(triples);
                }
                parsed.add(line);
            }
        } catch (Exception e) {
            call.reject("The handwriting could not be read: " + e.getMessage());
            return;
        }
        InkRecognizer.recognize(model, parsed, (texts, error) -> {
            if (error != null) {
                String msg = error.getMessage() == null ? "" : error.getMessage();
                call.reject("The handwriting could not be read: " + msg, msg.toLowerCase().contains("download") ? "NOT_DOWNLOADED" : "FAILED");
                return;
            }
            JSArray out = new JSArray();
            for (String t : texts) out.put(t);
            JSObject result = new JSObject();
            result.put("texts", out);
            call.resolve(result);
        });
    }
}
