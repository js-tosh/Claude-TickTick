package com.family.tasks;

import android.app.Activity;
import android.app.DatePickerDialog;
import android.app.Dialog;
import android.app.TimePickerDialog;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.PorterDuff;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.text.Editable;
import android.text.InputType;
import android.text.TextUtils;
import android.text.TextWatcher;
import android.text.format.DateFormat;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.TimePicker;
import android.widget.Toast;
import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The small "add a task" window a widget's + opens, over the home screen, with
 * the keyboard up. Nothing else opens: type the task, optionally pick a due date
 * (with a reminder at that time), a priority flag and where it goes (location,
 * folder, list), and send. The task is handed to the app the next time it runs
 * and shows in the widgets at once (NotificationActions.createFromWidget).
 */
public class QuickAddActivity extends Activity {

    /** Extras: the list to start in, and whether to start with today as the due date. */
    static final String EXTRA_LIST = "listId";
    static final String EXTRA_DUE_TODAY = "dueToday";
    /** Write the task by hand instead of typing it (the handwriting widget). */
    static final String EXTRA_INK = "ink";
    /** Where handwritten tasks' pages wait for the app (src/lib/inkInbox.ts picks them up). */
    static final String INK_INBOX = "ink-inbox";

    private Widgets.Colors k;
    private JSONArray lists;
    private JSONArray folders;
    private String inboxId = "";

    // What will be added.
    private String listId = "";
    private String dueDate;
    private String dueTime;
    private boolean remind;
    private int priority = 0;

    private EditText title;
    private EditText notes;
    private LinearLayout dateChip;
    private ImageView dateIcon;
    private TextView dateText;
    private ImageView flagIcon;
    private LinearLayout listChip;
    private ImageView listIcon;
    private TextView listText;
    private ImageView sendIcon;
    private FrameLayout root;
    private LinearLayout card;

    // Handwriting mode.
    private boolean inkMode;
    private InkPadView pad;
    private ImageView penTool;
    private ImageView eraserTool;
    private ImageView undoTool;
    private ImageView clearTool;
    private TextView fingersChip;
    private TextView inkHeading;
    private boolean sending;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        JSONObject data = WidgetStore.data(this);
        lists = data.optJSONArray("lists");
        folders = data.optJSONArray("folders");
        if (lists == null || lists.length() == 0) {
            // The app has never run, so there are no lists to offer: do it in the app.
            openApp();
            return;
        }
        k = Widgets.Colors.of(this, data);
        for (int i = 0; i < lists.length(); i++) {
            JSONObject l = lists.optJSONObject(i);
            if (l != null && l.optBoolean("isInbox")) inboxId = l.optString("id");
        }
        String wanted = getIntent().getStringExtra(EXTRA_LIST);
        // A list shared with me to view only cannot be added to: start in the Inbox instead.
        listId = listName(wanted) != null && !isReadOnly(wanted) ? wanted : inboxId;
        if (listId.isEmpty()) listId = lists.optJSONObject(0).optString("id");
        if (getIntent().getBooleanExtra(EXTRA_DUE_TODAY, false)) dueDate = TaskDates.key(Calendar.getInstance());
        inkMode = getIntent().getBooleanExtra(EXTRA_INK, false);

        if (inkMode) {
            // Nothing to type: no keyboard.
            getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN | WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING);
            buildUi();
            refresh();
            return;
        }
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE | WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        buildUi();
        refresh();
        title.requestFocus();
        title.postDelayed(new Runnable() {
            @Override
            public void run() {
                showKeyboard();
            }
        }, 200);
    }

    private void openApp() {
        Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (launch == null) launch = new Intent(this, MainActivity.class);
        launch.putExtra("launchAction", "quickAdd");
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        startActivity(launch);
        finish();
    }

    @Override
    public void finish() {
        super.finish();
        overridePendingTransition(0, 0);
    }

    /** Back, or a tap outside the window: close it, but ask first rather than lose handwriting. */
    private void leave() {
        if (inkMode && pad != null && !pad.isEmpty() && !sending) {
            new android.app.AlertDialog.Builder(this, pickerTheme())
                .setMessage("Discard your writing?")
                .setPositiveButton("Discard", new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface d, int which) {
                        finish();
                    }
                })
                .setNegativeButton("Keep writing", null)
                .show();
            return;
        }
        finish();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        leave();
    }

    /** The other widget was tapped while this window was open (typing vs. handwriting): start over in that mode. */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent.getBooleanExtra(EXTRA_INK, false) != inkMode) {
            setIntent(intent);
            recreate();
        }
    }

    // ---- The window --------------------------------------------------------------------

    private void buildUi() {
        root = new FrameLayout(this);
        root.setBackgroundColor(0x80000000);
        root.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                leave();
            }
        });

        card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackground(rounded(k.bg, 24));
        card.setPadding(dp(18), dp(14), dp(12), dp(8));
        card.setClickable(true); // taps on the card are not "outside"
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP);
        lp.setMargins(dp(12), dp(12), dp(12), 0);
        root.addView(card, lp);
        // Draws edge to edge on current Android: keep the card below the status bar.
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            @SuppressWarnings("deprecation")
            public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                FrameLayout.LayoutParams p = (FrameLayout.LayoutParams) card.getLayoutParams();
                p.topMargin = dp(12) + insets.getSystemWindowInsetTop();
                card.setLayoutParams(p);
                return insets;
            }
        });

        if (inkMode) buildInkArea();
        else buildTypingArea();

        // The toolbar: due date, priority flag, where it goes, and send.
        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(0, dp(6), 0, 0);

        dateIcon = icon(R.drawable.ic_qa_calendar);
        dateText = label();
        dateChip = chip(dateIcon, dateText, "Due date and reminder", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                pickDue();
            }
        });
        bar.addView(dateChip, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        flagIcon = icon(R.drawable.ic_qa_flag);
        LinearLayout flagChip = chip(flagIcon, null, "Priority", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                pickPriority();
            }
        });
        bar.addView(flagChip, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        listIcon = icon(R.drawable.ic_qa_inbox);
        listText = label();
        listText.setTypeface(Typeface.DEFAULT_BOLD);
        listChip = chip(listIcon, listText, "Location, folder and list", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                pickList();
            }
        });
        bar.addView(listChip, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        sendIcon = icon(R.drawable.ic_qa_send);
        LinearLayout send = chip(sendIcon, null, "Add task", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                add();
            }
        });
        bar.addView(send, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        card.addView(bar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        setContentView(root);
    }

    /** Title and description boxes (the + widgets). */
    private void buildTypingArea() {
        title = new EditText(this);
        title.setHint("What would you like to do?");
        title.setHintTextColor(k.muted);
        title.setTextColor(k.text);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setBackground(null);
        title.setPadding(0, dp(6), dp(6), dp(6));
        title.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        // Enter (Settings → Widgets): go to the description, add and close, or add and stay open for the next task.
        final String enter = enterMode(WidgetStore.data(this));
        title.setImeOptions("notes".equals(enter) ? EditorInfo.IME_ACTION_NEXT : EditorInfo.IME_ACTION_SEND);
        title.setOnEditorActionListener(new TextView.OnEditorActionListener() {
            @Override
            public boolean onEditorAction(TextView v, int actionId, KeyEvent event) {
                // Keyboards send their action key, or a plain Enter key (down, then up): act once.
                if (event != null && event.getAction() != KeyEvent.ACTION_DOWN) return true;
                onEnter(enter);
                return true;
            }
        });
        title.setOnKeyListener(new View.OnKeyListener() {
            @Override
            public boolean onKey(View v, int keyCode, KeyEvent event) {
                if (keyCode != KeyEvent.KEYCODE_ENTER && keyCode != KeyEvent.KEYCODE_NUMPAD_ENTER) return false;
                if (event.getAction() == KeyEvent.ACTION_DOWN) onEnter(enter);
                return true;
            }
        });
        title.setHorizontallyScrolling(false);
        title.setMaxLines(4);
        title.addTextChangedListener(new TextWatcher() {
            @Override
            public void beforeTextChanged(CharSequence s, int a, int b, int c) {}

            @Override
            public void onTextChanged(CharSequence s, int a, int b, int c) {}

            @Override
            public void afterTextChanged(Editable s) {
                refresh();
            }
        });
        card.addView(title, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        notes = new EditText(this);
        notes.setHint("Description");
        notes.setHintTextColor(k.muted);
        notes.setTextColor(k.text);
        notes.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        notes.setBackground(null);
        notes.setPadding(0, dp(6), dp(6), dp(6));
        notes.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        notes.setGravity(Gravity.TOP | Gravity.START);
        notes.setMinLines(3);
        notes.setMaxLines(6);
        card.addView(notes, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
    }

    /** A writing pad and its tools (the handwriting widget). */
    private void buildInkArea() {
        card.setPadding(dp(12), dp(8), dp(10), dp(8));
        LinearLayout tools = new LinearLayout(this);
        tools.setOrientation(LinearLayout.HORIZONTAL);
        tools.setGravity(Gravity.CENTER_VERTICAL);
        tools.setPadding(0, 0, 0, dp(6));

        penTool = toolButton(R.drawable.ic_qa_pen, "Pen", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                pad.setEraser(false);
                refresh();
            }
        });
        tools.addView(penTool, new LinearLayout.LayoutParams(dp(40), dp(40)));
        eraserTool = toolButton(R.drawable.ic_qa_eraser, "Eraser", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                pad.setEraser(true);
                refresh();
            }
        });
        LinearLayout.LayoutParams ep = new LinearLayout.LayoutParams(dp(40), dp(40));
        ep.leftMargin = dp(4);
        tools.addView(eraserTool, ep);

        TextView heading = new TextView(this);
        inkHeading = heading;
        heading.setText("Write it by hand");
        heading.setTextColor(k.muted);
        heading.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        heading.setSingleLine(true);
        heading.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams hp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        hp.leftMargin = dp(10);
        tools.addView(heading, hp);

        fingersChip = new TextView(this);
        fingersChip.setText("Fingers draw");
        fingersChip.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        fingersChip.setPadding(dp(10), dp(6), dp(10), dp(6));
        fingersChip.setVisibility(View.GONE);
        fingersChip.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                pad.setFingersDraw(!pad.fingersDraw());
                refresh();
            }
        });
        tools.addView(fingersChip, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        undoTool = toolButton(R.drawable.ic_qa_undo, "Undo", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                pad.undo();
            }
        });
        tools.addView(undoTool, new LinearLayout.LayoutParams(dp(40), dp(40)));
        clearTool = toolButton(R.drawable.ic_qa_clear, "Clear the page", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                pad.clear();
            }
        });
        tools.addView(clearTool, new LinearLayout.LayoutParams(dp(40), dp(40)));
        card.addView(tools, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        pad = new InkPadView(this);
        pad.setPlaceholder("Write your task here");
        pad.setContentDescription("Writing pad");
        pad.setListener(new InkPadView.Listener() {
            @Override
            public void onInkChanged() {
                refresh();
            }
        });
        int height = (int) (getResources().getDisplayMetrics().heightPixels * 0.48f);
        card.addView(pad, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, height));
    }

    private ImageView toolButton(int res, String description, View.OnClickListener l) {
        ImageView v = icon(res);
        v.setScaleType(ImageView.ScaleType.CENTER);
        v.setContentDescription(description);
        v.setClickable(true);
        v.setOnClickListener(l);
        return v;
    }

    /** Redraw the toolbar from what is chosen. */
    private void refresh() {
        boolean dated = dueDate != null;
        dateIcon.setImageResource(dated && remind ? R.drawable.ic_qa_bell : R.drawable.ic_qa_calendar);
        tint(dateIcon, dated ? k.accent : k.muted);
        dateText.setVisibility(dated ? View.VISIBLE : View.GONE);
        if (dated) dateText.setText(TaskDates.label(dueDate, dueTime, Calendar.getInstance(), DateFormat.is24HourFormat(this)));
        tint(flagIcon, priority > 0 ? k.priority(priority) : k.muted);
        String name = listName(listId);
        listText.setText(name == null ? "Inbox" : name);
        boolean inbox = listId.equals(inboxId);
        listIcon.setImageResource(inbox ? R.drawable.ic_qa_inbox : R.drawable.ic_qa_list);
        tint(listIcon, k.accent);
        listText.setTextColor(k.accent);
        if (inkMode) {
            boolean erasing = pad.isEraser();
            tint(penTool, erasing ? k.muted : k.accent);
            penTool.setBackground(erasing ? null : rounded(k.track, 10));
            tint(eraserTool, erasing ? k.accent : k.muted);
            eraserTool.setBackground(erasing ? rounded(k.track, 10) : null);
            tint(undoTool, pad.canUndo() ? k.text : withAlpha(k.muted, 110));
            tint(clearTool, pad.isEmpty() ? withAlpha(k.muted, 110) : k.text);
            fingersChip.setVisibility(pad.stylusSeen() ? View.VISIBLE : View.GONE);
            boolean fingers = pad.fingersDraw();
            fingersChip.setTextColor(fingers ? k.accent : k.muted);
            fingersChip.setBackground(rounded(fingers ? k.track : Color.TRANSPARENT, 14));
            tint(sendIcon, pad.isEmpty() || sending ? k.muted : k.accent);
            inkHeading.setText(sending ? "Adding…" : "Write it by hand");
            return;
        }
        tint(sendIcon, title.getText().toString().trim().isEmpty() ? k.muted : k.accent);
    }

    private static int withAlpha(int color, int alpha) {
        return Color.argb(alpha, Color.red(color), Color.green(color), Color.blue(color));
    }

    /** The new task as the app receives it (QueuedNewTask in src/lib/focusAlarmPlugin.ts). */
    private JSONObject taskJson(String id, String text, String description) throws Exception {
        JSONObject task = new JSONObject();
        task.put("id", id);
        task.put("listId", listId);
        task.put("title", text);
        task.put("notes", description);
        task.put("dueDate", dueDate == null ? JSONObject.NULL : dueDate);
        task.put("dueTime", dueDate == null || dueTime == null ? JSONObject.NULL : dueTime);
        task.put("priority", priority);
        boolean ring = dueDate != null && remind;
        task.put("reminderMinutes", ring ? (Object) 0 : JSONObject.NULL);
        task.put("reminderTime", ring && dueTime == null ? TaskDates.ALL_DAY_REMINDER_TIME : JSONObject.NULL);
        return task;
    }

    private void add() {
        add(true);
    }

    /** What Enter in the title does: "notes", "close" or "keepOpen" (the app's widgetEnter setting). */
    static String enterMode(JSONObject data) {
        String mode = data.optString("enterAction", "notes");
        return "close".equals(mode) || "keepOpen".equals(mode) ? mode : "notes";
    }

    private void onEnter(String mode) {
        if ("notes".equals(mode)) {
            notes.requestFocus();
            notes.setSelection(notes.getText().length());
            return;
        }
        add(!"keepOpen".equals(mode));
    }

    /** Add the typed task; then close the popup, or clear it for the next task (same list, date and priority). */
    private void add(boolean close) {
        if (inkMode) {
            addInk();
            return;
        }
        String text = title.getText().toString().trim();
        if (text.isEmpty()) {
            title.requestFocus();
            return;
        }
        try {
            JSONObject task = taskJson(UUID.randomUUID().toString(), text, notes.getText().toString().trim());
            NotificationActions.createFromWidget(getApplicationContext(), task);
            String where = listName(listId);
            Toast.makeText(this, "Added to " + (where == null ? "Inbox" : where), Toast.LENGTH_SHORT).show();
        } catch (Exception e) {
            Toast.makeText(this, "Could not add the task", Toast.LENGTH_SHORT).show();
            return;
        }
        if (!close) {
            title.setText("");
            notes.setText("");
            title.requestFocus();
            refresh();
            return;
        }
        hideKeyboard();
        finish();
    }

    /**
     * A handwritten task: its title is read from the writing (when the language's
     * handwriting pack is already on the phone), and the page itself goes with it.
     */
    private void addInk() {
        if (sending || pad == null || pad.isEmpty()) return;
        sending = true;
        refresh();
        final String id = UUID.randomUUID().toString();
        String lang = WidgetStore.data(this).optString("inkLang", "en-US");
        List<InkRecognizer.Line> lines = InkRecognizer.lines(pad.strokes(), InkPadView.PAGE_W);
        InkRecognizer.readIfReady(lang, lines, 4000, new InkRecognizer.Done() {
            @Override
            public void done(List<String> texts, Exception error) {
                finishInk(id, texts);
            }
        });
    }

    private void finishInk(String id, List<String> texts) {
        List<String> found = new ArrayList<>();
        if (texts != null) for (String t : texts) if (t != null && !t.trim().isEmpty()) found.add(t.trim());
        boolean read = !found.isEmpty();
        String text = read ? found.get(0) : "Handwritten task";
        if (text.length() > 200) text = text.substring(0, 200);
        String description = found.size() > 1 ? TextUtils.join("\n", found.subList(1, found.size())) : "";
        try {
            File dir = new File(getFilesDir(), INK_INBOX);
            if (!dir.isDirectory() && !dir.mkdirs()) throw new Exception("no folder");
            FileOutputStream png = new FileOutputStream(new File(dir, id + ".png"));
            try {
                pad.writePng(png);
            } finally {
                InkPadView.closeQuietly(png);
            }
            // The strokes last, under their final name only when complete: the app looks for the .json.
            File part = new File(dir, id + ".json.part");
            FileOutputStream json = new FileOutputStream(part);
            try {
                json.write(pad.toJson().toString().getBytes("UTF-8"));
            } finally {
                InkPadView.closeQuietly(json);
            }
            if (!part.renameTo(new File(dir, id + ".json"))) throw new Exception("not saved");
            NotificationActions.createFromWidget(getApplicationContext(), taskJson(id, text, description));
            String where = listName(listId);
            Toast.makeText(
                this,
                read ? "Added: " + text : "Added to " + (where == null ? "Inbox" : where) + ". Open it in the app to turn the writing into text.",
                Toast.LENGTH_LONG
            ).show();
        } catch (Exception e) {
            Toast.makeText(this, "Could not add the task", Toast.LENGTH_SHORT).show();
        }
        finish();
    }

    // ---- Due date + reminder ---------------------------------------------------------------

    private void pickDue() {
        hideKeyboard();
        new DueDialog().show();
    }

    /** Quick dates, a date, an optional time, and "remind me at the due time". */
    private final class DueDialog {
        private final Dialog dialog = new Dialog(QuickAddActivity.this);
        private String date = dueDate;
        private String time = dueTime;
        private boolean ring = remind;
        private TextView dateBtn;
        private TextView timeBtn;
        private CheckBox box;

        void show() {
            LinearLayout c = card(dialog, "Due date", false);

            LinearLayout quick = new LinearLayout(QuickAddActivity.this);
            quick.setOrientation(LinearLayout.HORIZONTAL);
            final Calendar now = Calendar.getInstance();
            quick.addView(quickButton("Today", TaskDates.key(now)), weight());
            quick.addView(quickButton("Tomorrow", TaskDates.addDays(TaskDates.key(now), 1)), weight());
            quick.addView(quickButton("Next Mon", TaskDates.nextMonday(now)), weight());
            quick.addView(quickButton("No date", null), weight());
            c.addView(quick, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

            dateBtn = valueRow(c, "Date", new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    chooseDate();
                }
            });
            timeBtn = valueRow(c, "Time", new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    chooseTime();
                }
            });

            box = new CheckBox(QuickAddActivity.this);
            box.setTextColor(k.text);
            box.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
            box.setButtonTintList(ColorStateList.valueOf(k.accent));
            box.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    ring = box.isChecked();
                    update();
                }
            });
            LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            bp.topMargin = dp(4);
            c.addView(box, bp);

            LinearLayout buttons = new LinearLayout(QuickAddActivity.this);
            buttons.setOrientation(LinearLayout.HORIZONTAL);
            buttons.setGravity(Gravity.END);
            buttons.addView(textButton("Cancel", k.muted, new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    dialog.dismiss();
                }
            }));
            buttons.addView(textButton("OK", k.accent, new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    dueDate = date;
                    dueTime = date == null ? null : time;
                    remind = date != null && ring;
                    refresh();
                    dialog.dismiss();
                }
            }));
            c.addView(buttons, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

            update();
            showDialog(dialog);
        }

        private TextView quickButton(String text, final String key) {
            TextView t = new TextView(QuickAddActivity.this);
            t.setText(text);
            t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            t.setTextColor(k.text);
            t.setGravity(Gravity.CENTER);
            t.setSingleLine(true);
            t.setBackground(rounded(k.track, 14));
            t.setPadding(dp(4), dp(9), dp(4), dp(9));
            t.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    date = key;
                    if (key == null) {
                        time = null;
                        ring = false;
                    }
                    update();
                }
            });
            return t;
        }

        private LinearLayout.LayoutParams weight() {
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
            p.rightMargin = dp(6);
            return p;
        }

        private void chooseDate() {
            Calendar c = date == null ? Calendar.getInstance() : TaskDates.parse(date);
            if (c == null) c = Calendar.getInstance();
            DatePickerDialog d = new DatePickerDialog(QuickAddActivity.this, pickerTheme(), new DatePickerDialog.OnDateSetListener() {
                @Override
                public void onDateSet(android.widget.DatePicker view, int y, int m, int day) {
                    Calendar picked = Calendar.getInstance();
                    picked.clear();
                    picked.set(y, m, day);
                    date = TaskDates.key(picked);
                    update();
                }
            }, c.get(Calendar.YEAR), c.get(Calendar.MONTH), c.get(Calendar.DAY_OF_MONTH));
            d.show();
        }

        private void chooseTime() {
            int h = 9;
            int m = 0;
            if (time != null) {
                try {
                    String[] p = time.split(":");
                    h = Integer.parseInt(p[0]);
                    m = Integer.parseInt(p[1]);
                } catch (Exception ignored) {}
            } else {
                Calendar n = Calendar.getInstance();
                h = n.get(Calendar.HOUR_OF_DAY);
                m = (n.get(Calendar.MINUTE) / 5 + 1) * 5 % 60;
                if (m < 5) h = (h + 1) % 24;
            }
            TimePickerDialog d = new TimePickerDialog(QuickAddActivity.this, pickerTheme(), new TimePickerDialog.OnTimeSetListener() {
                @Override
                public void onTimeSet(TimePicker view, int hour, int minute) {
                    time = String.format(java.util.Locale.US, "%02d:%02d", hour, minute);
                    if (date == null) date = TaskDates.key(Calendar.getInstance());
                    ring = true; // a time is usually set to be reminded; untick it if not
                    update();
                }
            }, h, m, DateFormat.is24HourFormat(QuickAddActivity.this));
            d.setButton(DialogInterface.BUTTON_NEUTRAL, "No time", new DialogInterface.OnClickListener() {
                @Override
                public void onClick(DialogInterface di, int which) {
                    time = null;
                    update();
                }
            });
            d.show();
        }

        private void update() {
            Calendar now = Calendar.getInstance();
            boolean is24 = DateFormat.is24HourFormat(QuickAddActivity.this);
            dateBtn.setText(date == null ? "No date" : TaskDates.label(date, null, now, is24));
            timeBtn.setText(time == null ? "No time" : TaskDates.timeLabel(time, is24));
            box.setEnabled(date != null);
            box.setAlpha(date != null ? 1f : 0.4f);
            box.setChecked(date != null && ring);
            box.setText(time != null ? "Remind me at the due time" : "Remind me on the day at " + TaskDates.timeLabel(TaskDates.ALL_DAY_REMINDER_TIME, is24));
        }
    }

    // ---- Priority -----------------------------------------------------------------------

    private void pickPriority() {
        hideKeyboard();
        final Dialog d = new Dialog(this);
        LinearLayout c = card(d, "Priority", false);
        int[] values = { 5, 3, 1, 0 };
        String[] names = { "Urgent", "High", "Medium", "Low" };
        for (int i = 0; i < values.length; i++) {
            final int value = values[i];
            c.addView(row(R.drawable.ic_qa_flag, value > 0 ? k.priority(value) : k.muted, names[i], value == priority, 0, new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    priority = value;
                    refresh();
                    d.dismiss();
                }
            }));
        }
        showDialog(d);
    }

    // ---- Where it goes: location, folder, list ---------------------------------------------------

    private void pickList() {
        hideKeyboard();
        final Dialog d = new Dialog(this);
        LinearLayout c = card(d, "Add to", true);
        ScrollView scroll = new ScrollView(this);
        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        scroll.addView(column);
        c.addView(scroll, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        if (!inboxId.isEmpty()) column.addView(listRow(d, inboxId, "Inbox", R.drawable.ic_qa_inbox, 0));
        place(d, column, "local", "Local", "On this phone", false);
        place(d, column, "cloud", "Cloud", "Your account, and lists shared with you", true);

        c.addView(textButton("Cancel", k.muted, new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                d.dismiss();
            }
        }), endAligned());
        showDialog(d);
    }

    /** One of the two places: its folders, each with its lists, then lists outside any folder. */
    private void place(Dialog d, LinearLayout column, String location, String name, String hint, boolean needsSignIn) {
        java.util.Set<String> folderIds = new java.util.HashSet<>();
        for (int f = 0; folders != null && f < folders.length(); f++) {
            JSONObject folder = folders.optJSONObject(f);
            if (folder != null && Widgets.inPlace(folder, location)) folderIds.add(folder.optString("id"));
        }
        TextView h = new TextView(this);
        h.setText(name);
        h.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        h.setTypeface(Typeface.DEFAULT_BOLD);
        h.setTextColor(k.muted);
        h.setPadding(dp(4), dp(14), 0, dp(2));
        column.addView(h);
        boolean any = false;
        for (int f = 0; folders != null && f < folders.length(); f++) {
            JSONObject folder = folders.optJSONObject(f);
            if (folder == null || !Widgets.inPlace(folder, location)) continue;
            any = true;
            column.addView(row(R.drawable.ic_qa_folder, k.muted, folder.optString("name"), false, 0, null));
            for (int l = 0; l < lists.length(); l++) {
                JSONObject list = lists.optJSONObject(l);
                if (list != null && !list.optBoolean("ro") && Widgets.inPlace(list, location) && folder.optString("id").equals(Widgets.shownFolder(list, folderIds))) {
                    column.addView(listRow(d, list.optString("id"), list.optString("name"), R.drawable.ic_qa_list, 1));
                }
            }
        }
        for (int l = 0; l < lists.length(); l++) {
            JSONObject list = lists.optJSONObject(l);
            if (list == null || list.optBoolean("ro") || list.optBoolean("isInbox") || !Widgets.inPlace(list, location)) continue;
            if (!Widgets.shownFolder(list, folderIds).isEmpty()) continue;
            any = true;
            column.addView(listRow(d, list.optString("id"), list.optString("name"), R.drawable.ic_qa_list, 0));
        }
        if (!any) {
            TextView note = new TextView(this);
            note.setText(needsSignIn ? "Nothing here yet. Cloud and shared lists arrive with sign-in." : "No lists yet.");
            note.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            note.setTextColor(k.muted);
            note.setPadding(dp(4), dp(4), 0, dp(4));
            column.addView(note);
        }
    }

    private View listRow(final Dialog d, final String id, String name, int iconRes, int indent) {
        return row(iconRes, k.accent, name, id.equals(listId), indent, new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                listId = id;
                refresh();
                d.dismiss();
            }
        });
    }

    private boolean isReadOnly(String id) {
        for (int i = 0; i < lists.length(); i++) {
            JSONObject l = lists.optJSONObject(i);
            if (l != null && id.equals(l.optString("id"))) return l.optBoolean("ro");
        }
        return false;
    }

    private String listName(String id) {
        if (id == null) return null;
        for (int i = 0; i < lists.length(); i++) {
            JSONObject l = lists.optJSONObject(i);
            if (l != null && id.equals(l.optString("id"))) return l.optString("name");
        }
        return null;
    }

    // ---- Small view helpers ----------------------------------------------------------------

    private int dp(float v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private GradientDrawable rounded(int color, float radiusDp) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(dp(radiusDp));
        return g;
    }

    private ImageView icon(int res) {
        ImageView v = new ImageView(this);
        v.setImageResource(res);
        return v;
    }

    private void tint(ImageView v, int color) {
        v.setColorFilter(color, PorterDuff.Mode.SRC_IN);
    }

    private TextView label() {
        TextView t = new TextView(this);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        t.setSingleLine(true);
        t.setEllipsize(TextUtils.TruncateAt.END);
        t.setPadding(dp(6), 0, 0, 0);
        return t;
    }

    /** An icon (and an optional text) that can be tapped, in a 40dp-high touch target. */
    private LinearLayout chip(ImageView icon, TextView text, String description, View.OnClickListener l) {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.HORIZONTAL);
        c.setGravity(Gravity.CENTER_VERTICAL);
        c.setMinimumHeight(dp(40));
        c.setPadding(dp(9), dp(8), dp(9), dp(8));
        c.setClickable(true);
        c.setContentDescription(description);
        c.setOnClickListener(l);
        TypedValue tv = new TypedValue();
        if (getTheme().resolveAttribute(android.R.attr.selectableItemBackgroundBorderless, tv, true)) c.setBackgroundResource(tv.resourceId);
        c.addView(icon, new LinearLayout.LayoutParams(dp(22), dp(22)));
        if (text != null) c.addView(text, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        return c;
    }

    /** A dialog's rounded card with a heading; `tall` lets the content use most of the screen. */
    private LinearLayout card(Dialog d, String heading, boolean tall) {
        d.requestWindowFeature(Window.FEATURE_NO_TITLE);
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setBackground(rounded(k.bg, 22));
        c.setPadding(dp(20), dp(18), dp(20), dp(8));
        TextView h = new TextView(this);
        h.setText(heading);
        h.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        h.setTypeface(Typeface.DEFAULT_BOLD);
        h.setTextColor(k.text);
        h.setPadding(0, 0, 0, dp(8));
        c.addView(h);
        d.setContentView(c);
        Window w = d.getWindow();
        if (w != null) {
            w.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
            w.setDimAmount(0.25f); // the window behind already has its own scrim
            int width = Math.min(dp(420), (int) (getResources().getDisplayMetrics().widthPixels * 0.92f));
            int height = tall ? (int) (getResources().getDisplayMetrics().heightPixels * 0.7f) : ViewGroup.LayoutParams.WRAP_CONTENT;
            w.setLayout(width, height);
        }
        return c;
    }

    /** Show a dialog, and bring the keyboard back to the task when it closes. */
    private void showDialog(Dialog d) {
        d.setOnDismissListener(new DialogInterface.OnDismissListener() {
            @Override
            public void onDismiss(DialogInterface di) {
                // Back to typing; the handwriting window has nothing to type in.
                if (isFinishing() || title == null) return;
                title.requestFocus();
                title.postDelayed(new Runnable() {
                    @Override
                    public void run() {
                        showKeyboard();
                    }
                }, 120);
            }
        });
        d.show();
    }

    private View row(int iconRes, int iconColor, String text, boolean selected, int indent, View.OnClickListener l) {
        LinearLayout r = new LinearLayout(this);
        r.setOrientation(LinearLayout.HORIZONTAL);
        r.setGravity(Gravity.CENTER_VERTICAL);
        r.setMinimumHeight(dp(46));
        r.setPadding(dp(4 + indent * 22), dp(6), dp(4), dp(6));
        if (l != null) {
            r.setClickable(true);
            r.setOnClickListener(l);
            TypedValue tv = new TypedValue();
            if (getTheme().resolveAttribute(android.R.attr.selectableItemBackground, tv, true)) r.setBackgroundResource(tv.resourceId);
        }
        ImageView i = icon(iconRes);
        tint(i, iconColor);
        r.addView(i, new LinearLayout.LayoutParams(dp(22), dp(22)));
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        t.setTextColor(l == null ? k.muted : k.text);
        t.setTypeface(l == null ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
        t.setSingleLine(true);
        t.setEllipsize(TextUtils.TruncateAt.END);
        t.setPadding(dp(14), 0, dp(8), 0);
        r.addView(t, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        if (selected) {
            ImageView check = icon(R.drawable.ic_qa_check);
            tint(check, k.accent);
            r.addView(check, new LinearLayout.LayoutParams(dp(22), dp(22)));
        }
        return r;
    }

    /** "Date    Wed, Dec 2" with the value tappable. */
    private TextView valueRow(LinearLayout parent, String name, View.OnClickListener l) {
        LinearLayout r = new LinearLayout(this);
        r.setOrientation(LinearLayout.HORIZONTAL);
        r.setGravity(Gravity.CENTER_VERTICAL);
        r.setMinimumHeight(dp(46));
        TextView n = new TextView(this);
        n.setText(name);
        n.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        n.setTextColor(k.muted);
        r.addView(n, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        TextView v = new TextView(this);
        v.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        v.setTextColor(k.accent);
        v.setTypeface(Typeface.DEFAULT_BOLD);
        v.setGravity(Gravity.CENTER_VERTICAL | Gravity.END);
        v.setPadding(dp(14), dp(10), dp(4), dp(10));
        v.setOnClickListener(l);
        r.addView(v, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(6);
        parent.addView(r, lp);
        return v;
    }

    private TextView textButton(String text, int color, View.OnClickListener l) {
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setTextColor(color);
        t.setPadding(dp(14), dp(12), dp(8), dp(12));
        t.setOnClickListener(l);
        return t;
    }

    private LinearLayout.LayoutParams endAligned() {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.gravity = Gravity.END;
        return p;
    }

    /** The system's date and time pickers, light or dark to match the app's colours. */
    private int pickerTheme() {
        return k.dark ? android.R.style.Theme_DeviceDefault_Dialog_Alert : android.R.style.Theme_DeviceDefault_Light_Dialog_Alert;
    }

    private void showKeyboard() {
        if (isFinishing() || title == null) return;
        InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
        if (imm != null) imm.showSoftInput(title, InputMethodManager.SHOW_IMPLICIT);
    }

    private void hideKeyboard() {
        InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
        View focus = getCurrentFocus();
        if (imm != null && focus != null) imm.hideSoftInputFromWindow(focus.getWindowToken(), 0);
    }
}
