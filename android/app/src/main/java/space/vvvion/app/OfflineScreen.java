package space.vvvion.app;

import android.content.Context;
import android.animation.ObjectAnimator;
import android.animation.ValueAnimator;
import android.os.Build;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Native dark "no connection" screen in the app's style. Never shows Chrome's error page. */
final class OfflineScreen extends FrameLayout {
    private final ObjectAnimator hover;

    OfflineScreen(Context c, Runnable onRetry) {
        super(c);
        setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                new int[] {0xFF211731, MainActivity.BG}));
        setPadding(dp(c, 18), dp(c, 18), dp(c, 18), dp(c, 18));
        setClickable(true);          // swallow touches meant for the page below
        float d = c.getResources().getDisplayMetrics().density;
        LinearLayout col = new LinearLayout(c);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setGravity(Gravity.CENTER_HORIZONTAL);
        col.setPadding(dp(c, 26), dp(c, 28), dp(c, 26), dp(c, 27));
        GradientDrawable panel = new GradientDrawable();
        panel.setColor(0xFF1B1729);
        panel.setStroke(dp(c, 1), 0xFF3B304D);
        panel.setCornerRadius(dp(c, 28));
        col.setBackground(panel);

        ImageView icon = new ImageView(c);
        icon.setImageResource(R.drawable.ic_offline);
        icon.setAlpha(0.9f);
        icon.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        col.addView(icon, new LinearLayout.LayoutParams(dp(c, 72), dp(c, 72)));
        hover = ObjectAnimator.ofFloat(icon, View.TRANSLATION_Y, 0f, -dp(c, 5));
        hover.setDuration(1900);
        hover.setRepeatMode(ValueAnimator.REVERSE);
        hover.setRepeatCount(ValueAnimator.INFINITE);

        TextView title = new TextView(c);
        title.setText(R.string.offline_title);
        title.setTextColor(Color.parseColor("#F4F2EE"));
        title.setTextSize(24);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams tp = new LinearLayout.LayoutParams(-2, -2);
        tp.topMargin = (int) (20 * d);
        col.addView(title, tp);

        TextView sub = new TextView(c);
        sub.setText(R.string.offline_sub);
        sub.setTextColor(Color.parseColor("#9A97A0"));
        sub.setTextSize(14.5f);
        sub.setGravity(Gravity.CENTER);
        sub.setLineSpacing(0, 1.15f);
        LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(-2, -2);
        sp.topMargin = (int) (8 * d);
        col.addView(sub, sp);

        TextView btn = new TextView(c);
        btn.setText(R.string.offline_retry);
        btn.setTextColor(Color.parseColor("#1B1526"));
        btn.setTextSize(16);
        btn.setTypeface(Typeface.DEFAULT_BOLD);
        btn.setGravity(Gravity.CENTER);
        btn.setMinHeight((int) (48 * d));
        btn.setPadding((int) (36 * d), (int) (12 * d), (int) (36 * d), (int) (12 * d));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor("#C4B5E8"));
        bg.setCornerRadius(24 * d);
        btn.setBackground(bg);
        btn.setClickable(true);
        btn.setFocusable(true);
        btn.setOnTouchListener((v, e) -> {
            int a = e.getActionMasked();
            v.setAlpha(a == android.view.MotionEvent.ACTION_DOWN ? 0.8f : (a == android.view.MotionEvent.ACTION_MOVE ? v.getAlpha() : 1f));
            return false;
        });
        btn.setOnClickListener(v -> onRetry.run());
        LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(-2, -2);
        bp.topMargin = (int) (28 * d);
        col.addView(btn, bp);

        int width = Math.min(dp(c, 360), c.getResources().getDisplayMetrics().widthPixels - dp(c, 36));
        addView(col, new FrameLayout.LayoutParams(width, -2, Gravity.CENTER));
        setVisibility(View.GONE);
    }

    private static int dp(Context context, int value) {
        return Math.round(context.getResources().getDisplayMetrics().density * value);
    }

    @Override protected void onVisibilityChanged(View changed, int visibility) {
        super.onVisibilityChanged(changed, visibility);
        if (hover == null || changed != this) return;
        if (visibility == View.VISIBLE && (Build.VERSION.SDK_INT < 26 || ValueAnimator.areAnimatorsEnabled())) hover.start();
        else {
            hover.cancel();
            ((View) hover.getTarget()).setTranslationY(0);
        }
    }

    @Override protected void onDetachedFromWindow() {
        hover.cancel();
        super.onDetachedFromWindow();
    }
}
