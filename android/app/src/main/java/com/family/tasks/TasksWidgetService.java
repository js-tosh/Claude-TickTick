package com.family.tasks;

import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/** Feeds the rows of the task widgets: tasks, with day headings in the next-7-days view. */
public class TasksWidgetService extends RemoteViewsService {

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new Factory(
            getApplicationContext(),
            intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, 0),
            intent.getStringExtra("type"),
            intent.getStringExtra("view"),
            intent.getBooleanExtra("compact", false)
        );
    }

    static final class Row {
        boolean header;
        /** A heading's view ("list:<id>"): tapping it opens that list in the app. */
        String key = "";
        String id = "";
        String text = "";
        String meta = "";
        int priority;
        boolean note;
    }

    static final class Factory implements RemoteViewsFactory {
        private final Context context;
        private final int widgetId;
        private final String type;
        /** A fixed view (the matrix's quadrants), or null: the one this widget was configured with. */
        private final String fixedView;
        /** Matrix quadrants: a smaller row without the due date. */
        private final boolean compact;
        private final List<Row> rows = new ArrayList<>();
        private Widgets.Colors colors;

        Factory(Context context, int widgetId, String type, String fixedView, boolean compact) {
            this.context = context;
            this.widgetId = widgetId;
            this.type = type == null ? Widgets.TYPE_TASKS : type;
            this.fixedView = fixedView;
            this.compact = compact;
        }

        @Override
        public void onCreate() {}

        @Override
        public void onDataSetChanged() {
            rows.clear();
            JSONObject data = WidgetStore.data(context);
            colors = Widgets.Colors.forWidget(context, data);
            String key = fixedView != null
                ? fixedView
                : Widgets.TYPE_WEEK.equals(type) ? "week" : WidgetStore.config(context, widgetId).optString("key", "inbox");
            try {
                JSONObject views = data.optJSONObject("views");
                JSONArray rows = views == null ? null : views.optJSONArray(key);
                // Tasks by list: the same view, grouped under folder and list (until the app has made it, ungrouped).
                if (views != null && Widgets.TYPE_TREE.equals(type) && fixedView == null) {
                    JSONArray tree = views.optJSONArray("tree:" + key);
                    if (tree != null) rows = tree;
                }
                addTasks(rows);
            } catch (Exception ignored) {}
        }

        private void addTasks(JSONArray tasks) throws Exception {
            for (int i = 0; tasks != null && i < tasks.length(); i++) {
                JSONObject t = tasks.getJSONObject(i);
                Row r = new Row();
                if (t.has("h")) { // a day heading ("Today", "No date", ...)
                    r.header = true;
                    r.text = t.optString("h");
                    r.key = t.optString("k");
                    rows.add(r);
                    continue;
                }
                r.id = t.optString("id");
                r.text = t.optString("t");
                r.meta = t.optString("m");
                r.priority = t.optInt("p");
                r.note = t.optInt("n") == 1;
                rows.add(r);
            }
        }

        @Override
        public void onDestroy() {
            rows.clear();
        }

        @Override
        public int getCount() {
            return rows.size();
        }

        @Override
        public RemoteViews getViewAt(int position) {
            if (position < 0 || position >= rows.size()) return null;
            Row r = rows.get(position);
            Widgets.Colors k = colors != null ? colors : Widgets.Colors.forWidget(context, new JSONObject());
            if (r.header) {
                RemoteViews h = new RemoteViews(context.getPackageName(), R.layout.widget_week_header);
                h.setTextViewText(R.id.header_text, r.text);
                h.setTextColor(R.id.header_text, k.muted);
                if (r.key.startsWith("list:")) {
                    h.setTextViewText(R.id.header_text, r.text + "  \u203A");
                    h.setOnClickFillInIntent(R.id.header_text, new Intent().putExtra("op", "open").putExtra("launchAction", "openView").putExtra("viewKey", r.key));
                }
                return h;
            }
            RemoteViews rv = new RemoteViews(context.getPackageName(), compact ? R.layout.widget_matrix_item : R.layout.widget_task_item);
            rv.setTextViewText(R.id.item_title, r.text);
            rv.setTextColor(R.id.item_title, k.text);
            if (r.meta.isEmpty()) {
                rv.setViewVisibility(R.id.item_meta, View.GONE);
            } else {
                rv.setViewVisibility(R.id.item_meta, View.VISIBLE);
                rv.setTextViewText(R.id.item_meta, r.meta);
                rv.setTextColor(R.id.item_meta, k.muted);
            }
            rv.setOnClickFillInIntent(R.id.item_title_box, new Intent().putExtra("op", "open").putExtra("launchAction", "openTask").putExtra("taskId", r.id));
            if (r.note) {
                rv.setViewVisibility(R.id.item_check, View.GONE);
                rv.setViewVisibility(R.id.item_note, View.VISIBLE);
                rv.setTextColor(R.id.item_note, k.accent);
            } else {
                rv.setViewVisibility(R.id.item_note, View.GONE);
                rv.setViewVisibility(R.id.item_check, View.VISIBLE);
                rv.setInt(R.id.item_ring, "setColorFilter", k.priority(r.priority));
                rv.setOnClickFillInIntent(R.id.item_check, new Intent().putExtra("op", "taskDone").putExtra("taskId", r.id));
            }
            return rv;
        }

        @Override
        public RemoteViews getLoadingView() {
            return null;
        }

        @Override
        public int getViewTypeCount() {
            return 2;
        }

        @Override
        public long getItemId(int position) {
            return position;
        }

        @Override
        public boolean hasStableIds() {
            return false;
        }
    }
}
