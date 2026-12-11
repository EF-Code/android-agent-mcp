package me.efcode.mcpfixture;

import android.app.Activity;
import android.os.Bundle;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

public final class MainActivity extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        TextView status = new TextView(this);
        status.setText("Counter: 0");
        Button increment = new Button(this);
        increment.setText("Increment");
        increment.setContentDescription("Increase fixture counter");
        increment.setOnClickListener(view -> {
            int count = Integer.parseInt(status.getText().toString().substring("Counter: ".length()));
            status.setText("Counter: " + (count + FixtureVariant.INCREMENT));
        });
        root.addView(status);
        root.addView(increment);
        setContentView(root);
    }
}
