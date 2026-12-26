package com.aks.freecaller.bridge;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.text.InputType;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Locale;

/**
 * Main configuration & live hardware monitor for AKS SIM Bridge (Infinix Hot 8 X650C, Android 9).
 * Pre-populates non-secret registered device identity; device API key is stored via EncryptedSharedPreferences.
 */
public class MainActivity extends AppCompatActivity {

    private static final int REQ_PERMISSIONS = 2001;

    private EditText urlInput;
    private EditText deviceIdInput;
    private EditText tokenInput;
    private TextView connectionStatusText;
    private TextView deviceTelemetryText;
    private TextView simStatusText;

    private final BroadcastReceiver statusReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (BridgeForegroundService.ACTION_STATUS_UPDATE.equals(intent.getAction())) {
                String status = intent.getStringExtra(BridgeForegroundService.EXTRA_STATUS);
                String lastHb = intent.getStringExtra(BridgeForegroundService.EXTRA_LAST_HEARTBEAT);
                connectionStatusText.setText(
                        "Service Status: " + (status != null ? status : "Unknown")
                                + "\nLast Heartbeat: " + (lastHb != null ? lastHb : "Never")
                );
                renderTelemetryAndSims();
            }
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(44, 40, 44, 48);

        TextView title = new TextView(this);
        title.setText("AKS SIM Bridge · Infinix Hot 8");
        title.setTextSize(20);
        root.addView(title);

        TextView identity = new TextView(this);
        identity.setText(
                "Device: Infinix Hot 8\nEnter the Device ID issued by your deployed AKS server below."
                        + "\nTarget: Infinix Hot 8 X650C · Android 9 (API 28)"
                        + "\nApp Version: " + BuildConfig.VERSION_NAME
        );
        identity.setPadding(0, 10, 0, 24);
        root.addView(identity);

        TextView urlLabel = new TextView(this);
        urlLabel.setText("HTTPS Backend Gateway URL");
        root.addView(urlLabel);

        urlInput = new EditText(this);
        urlInput.setInputType(InputType.TYPE_TEXT_VARIATION_URI);
        urlInput.setHint("https://your-gateway-url");
        root.addView(urlInput);

        TextView deviceIdLabel = new TextView(this);
        deviceIdLabel.setText("Registered Device ID (from Admin Panel → Android Devices)");
        deviceIdLabel.setPadding(0, 12, 0, 0);
        root.addView(deviceIdLabel);
        deviceIdInput = new EditText(this);
        deviceIdInput.setSingleLine(true);
        deviceIdInput.setHint("dev_...");
        root.addView(deviceIdInput);

        TextView tokenLabel = new TextView(this);
        tokenLabel.setText("Device API Key (from Admin Panel → Rotate/Register Key)");
        tokenLabel.setPadding(0, 12, 0, 0);
        root.addView(tokenLabel);

        tokenInput = new EditText(this);
        tokenInput.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        tokenInput.setHint("aks_dev_...");
        root.addView(tokenInput);

        SharedPreferences prefs = DeviceTelemetry.getSecurePrefs(this);
        String savedUrl = prefs.getString(DeviceTelemetry.KEY_SERVER_URL, "");
        urlInput.setText(savedUrl != null && !savedUrl.isEmpty()
                ? savedUrl
                : BuildConfig.DEFAULT_BACKEND_URL);
        tokenInput.setText(prefs.getString(DeviceTelemetry.KEY_DEVICE_TOKEN, ""));
        deviceIdInput.setText(prefs.getString(DeviceTelemetry.KEY_DEVICE_ID, ""));

        Button saveAndStart = new Button(this);
        saveAndStart.setText("Save & Start 24/7 Bridge Service");
        saveAndStart.setOnClickListener(v -> saveAndStartService());
        root.addView(saveAndStart);

        Button sendHbNow = new Button(this);
        sendHbNow.setText("Send Heartbeat Now");
        sendHbNow.setOnClickListener(v -> triggerImmediateHeartbeat());
        root.addView(sendHbNow);

        Button permBtn = new Button(this);
        permBtn.setText("Request Phone & Dual SIM Permissions");
        permBtn.setOnClickListener(v -> requestTelephonyPermissions());
        root.addView(permBtn);

        Button batteryBtn = new Button(this);
        batteryBtn.setText("Disable Battery Optimization");
        batteryBtn.setOnClickListener(v -> requestBatteryExemption());
        root.addView(batteryBtn);

        Button refreshBtn = new Button(this);
        refreshBtn.setText("Refresh Network, Battery & SIM 1/2");
        refreshBtn.setOnClickListener(v -> renderTelemetryAndSims());
        root.addView(refreshBtn);

        Button stopBtn = new Button(this);
        stopBtn.setText("Stop Bridge Service");
        stopBtn.setOnClickListener(v -> stopService(new Intent(this, BridgeForegroundService.class)));
        root.addView(stopBtn);

        connectionStatusText = new TextView(this);
        connectionStatusText.setPadding(0, 24, 0, 12);
        connectionStatusText.setText("Service Status: Idle\nLast Heartbeat: Never");
        root.addView(connectionStatusText);

        deviceTelemetryText = new TextView(this);
        deviceTelemetryText.setPadding(0, 8, 0, 16);
        root.addView(deviceTelemetryText);

        simStatusText = new TextView(this);
        simStatusText.setPadding(0, 8, 0, 0);
        root.addView(simStatusText);

        ScrollView scroll = new ScrollView(this);
        scroll.addView(root);
        setContentView(scroll);

        renderTelemetryAndSims();
    }

    @Override
    protected void onResume() {
        super.onResume();
        IntentFilter filter = new IntentFilter(BridgeForegroundService.ACTION_STATUS_UPDATE);
        registerReceiver(statusReceiver, filter);
        renderTelemetryAndSims();
    }

    @Override
    protected void onPause() {
        super.onPause();
        try {
            unregisterReceiver(statusReceiver);
        } catch (IllegalArgumentException ignored) {}
    }

    private boolean saveCredentials() {
        String url = urlInput.getText().toString().trim().replaceAll("/+$", "");
        String token = tokenInput.getText().toString().trim();
        String deviceId = deviceIdInput.getText().toString().trim();
        if (!url.startsWith("https://")) {
            Toast.makeText(this, "Enter a valid HTTPS backend URL.", Toast.LENGTH_LONG).show();
            return false;
        }
        if (!deviceId.startsWith("dev_")) {
            Toast.makeText(this, "Enter the registered dev_... Device ID from Admin Panel.", Toast.LENGTH_LONG).show();
            return false;
        }
        if (!token.startsWith("aks_dev_")) {
            Toast.makeText(this, "Enter the aks_dev_... API key from Admin Panel.", Toast.LENGTH_LONG).show();
            return false;
        }
        DeviceTelemetry.getSecurePrefs(this).edit()
                .putString(DeviceTelemetry.KEY_SERVER_URL, url)
                .putString(DeviceTelemetry.KEY_DEVICE_TOKEN, token)
                .putString(DeviceTelemetry.KEY_DEVICE_ID, deviceId)
                .putString(DeviceTelemetry.KEY_DEVICE_NAME, "Infinix Hot 8")
                .apply();
        return true;
    }

    private void saveAndStartService() {
        if (!saveCredentials()) return;
        Intent serviceIntent = new Intent(this, BridgeForegroundService.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(serviceIntent);
        } else {
            startService(serviceIntent);
        }
        Toast.makeText(this, "24/7 Bridge Service started.", Toast.LENGTH_SHORT).show();
    }

    private void triggerImmediateHeartbeat() {
        if (!saveCredentials()) return;
        Intent serviceIntent = new Intent(this, BridgeForegroundService.class);
        serviceIntent.setAction(BridgeForegroundService.ACTION_SEND_HEARTBEAT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(serviceIntent);
        } else {
            startService(serviceIntent);
        }
        Toast.makeText(this, "Sending real device heartbeat...", Toast.LENGTH_SHORT).show();
    }

    private void requestTelephonyPermissions() {
        ActivityCompat.requestPermissions(this, new String[]{
                Manifest.permission.READ_PHONE_STATE,
                Manifest.permission.CALL_PHONE,
                Manifest.permission.ANSWER_PHONE_CALLS
        }, REQ_PERMISSIONS);
    }

    private void requestBatteryExemption() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            if (pm != null && !pm.isIgnoringBatteryOptimizations(getPackageName())) {
                Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                intent.setData(Uri.parse("package:" + getPackageName()));
                startActivity(intent);
            } else {
                Toast.makeText(this, "Already exempt from battery optimization.", Toast.LENGTH_SHORT).show();
            }
        }
    }

    private void renderTelemetryAndSims() {
        String net = DeviceTelemetry.getNetworkTransport(this).toUpperCase(Locale.US);
        int battery = DeviceTelemetry.getBatteryLevel(this);
        boolean charging = DeviceTelemetry.isCharging(this);
        boolean batteryExempt = DeviceTelemetry.isIgnoringBatteryOptimizations(this);

        deviceTelemetryText.setText(
                "Actual Device Telemetry:\n"
                        + "• Network: " + net + "\n"
                        + "• Battery: " + (battery >= 0 ? battery + "%" : "Unknown")
                        + (charging ? " (Charging)" : " (On Battery)") + "\n"
                        + "• Battery Optimization Exempt: " + (batteryExempt ? "Yes" : "No") + "\n"
                        + "• READ_PHONE_STATE: " + (SimHelper.hasPhonePermission(this) ? "Granted" : "Denied") + "\n"
                        + "• CALL_PHONE: " + (SimHelper.hasCallPermission(this) ? "Granted" : "Denied")
        );

        JSONArray sims = SimHelper.readInstalledSims(this);
        StringBuilder sb = new StringBuilder("Detected Real SIM Slots:\n");
        for (int i = 0; i < sims.length(); i++) {
            JSONObject sim = sims.optJSONObject(i);
            if (sim == null) continue;
            sb.append("\n").append(sim.optString("slot")).append(" (Slot ")
                    .append(sim.optInt("slotIndex") + 1).append("): ")
                    .append(sim.optBoolean("isPresent") ? "INSTALLED" : "NOT DETECTED").append("\n");
            sb.append("  Operator: ").append(sim.isNull("operatorName") ? "—" : sim.optString("operatorName")).append("\n");
            sb.append("  Network: ").append(sim.isNull("networkAvailable") ? "Unknown" : (sim.optBoolean("networkAvailable") ? "In Service" : "No Service"));
            if (!sim.isNull("networkType")) sb.append(" (").append(sim.optString("networkType")).append(")");
            sb.append("\n");
            sb.append("  Signal Level: ").append(sim.isNull("signalLevel") ? "Unavailable" : (sim.optInt("signalLevel") + "/4")).append("\n");
            sb.append("  Subscription ID: ").append(sim.isNull("subscriptionId") ? "—" : sim.optInt("subscriptionId")).append("\n");
            sb.append("  PhoneAccountHandle: ").append(sim.isNull("phoneAccountHandleId") ? "—" : sim.optString("phoneAccountHandleId")).append("\n");
            if (!sim.isNull("deviceNote")) {
                sb.append("  Note: ").append(sim.optString("deviceNote")).append("\n");
            }
        }
        simStatusText.setText(sb.toString());
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        renderTelemetryAndSims();
    }
}
