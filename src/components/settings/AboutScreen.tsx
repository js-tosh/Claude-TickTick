/** What the app keeps where, and the quick-add shortcuts. */
export function AboutScreen() {
  return (
    <>
      <div className="settings-group">
        <h3>Where your data lives</h3>
        <p className="muted">
          Lists marked <strong>Local</strong>, habits and focus history stay on this device. Lists in <strong>Cloud</strong> are saved to your account so
          every device you sign in on shows the same ones; people you share a list with see only that list.
        </p>
      </div>
      <div className="settings-group">
        <h3>Quick add</h3>
        <p className="muted small">
          The add box understands <code>!urgent</code> / <code>!high</code> / <code>!medium</code> (new tasks are Low), <code>#tag</code>, <code>@list</code> (a list or
          folder name), times like <code>3pm</code> or <code>at 12:10</code> (which also set a reminder), <code>today</code>, <code>tomorrow</code>, weekday
          names, <code>next week</code> and dates like <code>2026-10-03</code>.
        </p>
      </div>
      <div className="settings-group">
        <h3>Version</h3>
        <p className="muted small">
          {__APP_BUILD__}. The phone app and the website show the same code here when they are up to date. If the website shows an older one,
          close every tab of it and open it again.
        </p>
      </div>
      <div className="settings-group">
        <h3>Won't do</h3>
        <p className="muted small">
          For a task you decide not to do. Open it and tap the crossed box, or long-press tasks and choose Won't do. It leaves your lists and stops
          reminding you, and stays under <strong>Won't Do</strong> in the side panel in case you change your mind.
        </p>
      </div>
    </>
  );
}
