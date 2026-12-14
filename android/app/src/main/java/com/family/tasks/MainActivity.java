package com.family.tasks;

import android.content.Intent;
import android.graphics.Rect;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import com.getcapacitor.BridgeActivity;
import java.util.Collections;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(FocusAlarmPlugin.class);
        registerPlugin(DeviceCalendarPlugin.class);
        registerPlugin(HandwritingPlugin.class);
        super.onCreate(savedInstanceState);
        FocusAlarmPlugin.onLaunchIntent(getIntent());
        reserveLeftEdgeForSwipe();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        FocusAlarmPlugin.onLaunchIntent(intent);
    }

    /**
     * Swiping from the left edge opens the lists panel. With gesture navigation
     * that edge swipe is "back", so a strip of the left edge, mid-screen, is given
     * to the app (Android allows 200dp tall). Back still works everywhere else.
     */
    private void reserveLeftEdgeForSwipe() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return;
        final View decor = getWindow().getDecorView();
        decor.addOnLayoutChangeListener(new View.OnLayoutChangeListener() {
            @Override
            public void onLayoutChange(View v, int l, int t, int r, int b, int ol, int ot, int or, int ob) {
                float density = getResources().getDisplayMetrics().density;
                int height = b - t;
                int top = Math.max(0, height / 2 - (int) (100 * density));
                Rect strip = new Rect(0, top, (int) (32 * density), Math.min(height, top + (int) (200 * density)));
                v.setSystemGestureExclusionRects(Collections.singletonList(strip));
            }
        });
    }
}
