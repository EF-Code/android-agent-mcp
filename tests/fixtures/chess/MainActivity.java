package me.efcode.chessbench;

import android.app.Activity;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.graphics.Color;
import android.util.Log;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.Locale;

public final class MainActivity extends Activity {
    private static final long LIMIT_MS = 300_000;
    private static final String TAG = "ChessInputBench";
    private final char[] board =
        "rnbqkbnrpppppppp................................PPPPPPPPRNBQKBNR".toCharArray();
    private final TextView[] squares = new TextView[64];
    private final long[] remaining = {LIMIT_MS, LIMIT_MS};
    private final Handler timer = new Handler(Looper.getMainLooper());
    private int selected = -1, ply = 0;
    private long turnStarted;
    private boolean active;
    private TextView status;
    private Button start;
    private String last = "";
    private String result = "ready";

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        setContentView(root);
        status = new TextView(this);
        status.setGravity(Gravity.CENTER);
        status.setTextSize(16);
        root.addView(status, new LinearLayout.LayoutParams(-1, dp(50)));
        int side = Math.min(getResources().getDisplayMetrics().widthPixels, dp(360)) / 8;
        for (int rank = 0; rank < 8; rank++) {
            LinearLayout row = new LinearLayout(this);
            row.setGravity(Gravity.CENTER);
            root.addView(row, new LinearLayout.LayoutParams(-1, side));
            for (int file = 0; file < 8; file++) {
                final int i = rank * 8 + file;
                TextView square = new TextView(this);
                squares[i] = square;
                square.setContentDescription("square " + (char)('a' + file) + (8 - rank));
                square.setTextColor(Color.BLACK);
                square.setTextSize(28);
                square.setGravity(Gravity.CENTER);
                square.setOnClickListener(view -> tap(i));
                row.addView(square, new LinearLayout.LayoutParams(side, side));
            }
        }
        start = new Button(this);
        start.setAllCaps(false);
        start.setContentDescription("Start chess benchmark");
        start.setText("Start 5+0");
        start.setOnClickListener(v -> {
            if (turnStarted != 0) return;
            start.setEnabled(false);
            active = true;
            result = "playing";
            turnStarted = SystemClock.elapsedRealtime();
            Log.i(TAG, "START " + turnStarted);
            tick.run();
        });
        root.addView(start, new LinearLayout.LayoutParams(-2, dp(56)));
        render();
    }

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            deadline(SystemClock.elapsedRealtime());
            renderStatus();
            if (active) timer.postDelayed(this, 200);
        }
    };

    private void deadline(long now) {
        if (active && now - turnStarted >= remaining[ply % 2]) {
            remaining[ply % 2] = 0;
            active = false;
            result = "timeout";
            Log.i(TAG, "FLAG " + ply + " " + now);
        }
    }

    private void tap(int i) {
        long now = SystemClock.elapsedRealtime();
        deadline(now);
        if (!active) return;
        int acceptedPly = 0;
        String move = GameLine.MOVES[ply];
        int from = index(move.charAt(0), move.charAt(1));
        int to = index(move.charAt(2), move.charAt(3));
        if (selected < 0 && i == from) {
            selected = i;
            Log.i(TAG, "SELECT " + (ply + 1) + " " + now);
        } else if (selected == from && i == to) {
            long spent = now - turnStarted;
            remaining[ply % 2] -= spent;
            board[to] = board[from];
            board[from] = '.';
            selected = -1;
            last = move;
            ply++;
            acceptedPly = ply;
            trace(acceptedPly, "accepted");
            turnStarted = now;
            Log.i(TAG, "MOVE " + ply + " " + move + " " + now + " " + spent
                + " " + remaining[0] + " " + remaining[1]);
            if (ply == GameLine.MOVES.length) {
                result = "1-0 checkmate";
                active = false;
            }
        } else {
            Log.i(TAG, "REJECT " + (ply + 1) + " " + i);
            selected = -1;
        }
        if (acceptedPly != 0 && android.os.Build.VERSION.SDK_INT >= 29
                && status.isHardwareAccelerated()) {
            final int committedPly = acceptedPly;
            status.getViewTreeObserver().registerFrameCommitCallback(
                () -> trace(committedPly, "frameCommitted"));
        }
        render();
        if (acceptedPly != 0) trace(acceptedPly, "renderSubmitted");
    }

    private void trace(int moveIndex, String event) {
        Log.i(TAG, "TRACE " + moveIndex + " " + event + " " + SystemClock.elapsedRealtimeNanos());
    }

    private void render() {
        final String symbols = "♜♞♝♛♚♟♖♘♗♕♔♙";
        for (int i = 0; i < 64; i++) {
            int p = "rnbqkpRNBQKP".indexOf(board[i]);
            squares[i].setText(p < 0 ? "" : symbols.substring(p, p + 1));
            squares[i].setBackgroundColor(selected == i ? 0xfff5d25d :
                ((i / 8 + i % 8) % 2 == 0 ? 0xfff0d9b5 : 0xffb58863));
        }
        renderStatus();
    }

    private void renderStatus() {
        long now = SystemClock.elapsedRealtime();
        long w = remaining[0], b = remaining[1];
        if (active && ply % 2 == 0) w -= now - turnStarted;
        if (active && ply % 2 == 1) b -= now - turnStarted;
        status.setText(String.format(Locale.ROOT, "White %s    Black %s\nPly %d %s  %s",
            clock(w), clock(b), ply, last, result));
    }

    private static String clock(long ms) {
        long s = (Math.max(0, ms) + 999) / 1000;
        return String.format(Locale.ROOT, "%d:%02d", s / 60, s % 60);
    }

    private static int index(char file, char rank) { return (8 - (rank - '0')) * 8 + file - 'a'; }
    private int dp(float n) { return Math.round(n * getResources().getDisplayMetrics().density); }

    @Override protected void onDestroy() {
        timer.removeCallbacks(tick);
        super.onDestroy();
    }
}
