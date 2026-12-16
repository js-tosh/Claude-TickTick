package com.family.tasks;

/** Tasks from a chosen view, grouped under their folder and list (Widgets.TYPE_TREE). */
public class ListsWidgetProvider extends BaseWidgetProvider {
    @Override
    String type() {
        return Widgets.TYPE_TREE;
    }
}
