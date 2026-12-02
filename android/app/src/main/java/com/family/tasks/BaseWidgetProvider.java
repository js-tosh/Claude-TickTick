package com.family.tasks;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;

/** Draws one kind of widget; the four providers only say which. */
abstract class BaseWidgetProvider extends AppWidgetProvider {

    abstract String type();

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] widgetIds) {
        for (int id : widgetIds) Widgets.update(context, manager, id, type());
    }

    /** Resized: the pictures are drawn for the widget's size, so draw them again. */
    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int widgetId, android.os.Bundle newOptions) {
        Widgets.update(context, manager, widgetId, type());
    }

    @Override
    public void onDeleted(Context context, int[] widgetIds) {
        for (int id : widgetIds) WidgetStore.deleteConfig(context, id);
    }
}
