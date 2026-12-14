package com.family.tasks;

/** The handwriting widget: tap to write a task by hand (QuickAddActivity in ink mode). */
public class InkWidgetProvider extends BaseWidgetProvider {
    @Override
    String type() {
        return Widgets.TYPE_INK;
    }
}
