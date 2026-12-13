package app.branches.viewer;

import android.app.Activity;
import android.webkit.ValueCallback;

public class BackResult implements ValueCallback {
    private final Activity activity;

    public BackResult(Activity activity) {
        this.activity = activity;
    }

    @Override
    public void onReceiveValue(Object value) {
        if (!"true".equals(value)) {
            activity.finish();
        }
    }
}
