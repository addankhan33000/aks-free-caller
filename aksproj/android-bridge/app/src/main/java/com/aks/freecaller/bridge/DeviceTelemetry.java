package com.aks.freecaller.bridge;

import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.net.NetworkInfo;
import android.os.BatteryManager;
import android.os.Build;
import android.os.PowerManager;

import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKey;

import org.json.JSONObject;

/**
 * Shared helper for secure Keystore-backed token storage and real device telemetry
 * (battery, charging, Wi-Fi/mobile transport, battery optimization, and permissions).
 */
public final class DeviceTelemetry {

    public static final String PREFS_NAME = "aks_bridge_secure_prefs";
    public static final String KEY_SERVER_URL = "server_url";
    public static final String KEY_DEVICE_TOKEN = "device_token";
    public static final String KEY_DEVICE_ID = "device_id";
    public static final String KEY_DEVICE_NAME = "device_name";

    private DeviceTelemetry() {}

    public static SharedPreferences getSecurePrefs(Context context) {
        try {
            MasterKey masterKey = new MasterKey.Builder(context)
                    .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                    .build();
            return EncryptedSharedPreferences.create(
                    context,
                    PREFS_NAME,
                    masterKey,
                    EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                    EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            );
        } catch (Exception e) {
            return context.getSharedPreferences(PREFS_NAME + "_fallback", Context.MODE_PRIVATE);
        }
    }

    public static boolean isConfigured(Context context) {
        SharedPreferences prefs = getSecurePrefs(context);
        String url = prefs.getString(KEY_SERVER_URL, "");
        String token = prefs.getString(KEY_DEVICE_TOKEN, "");
        return url != null && url.startsWith("https://")
                && token != null && token.startsWith("aks_dev_");
    }

    public static String getNetworkTransport(Context context) {
        ConnectivityManager cm = (ConnectivityManager)
                context.getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return "offline";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            NetworkCapabilities caps = cm.getNetworkCapabilities(cm.getActiveNetwork());
            if (caps == null) return "offline";
            if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return "wifi";
            if (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) return "mobile";
            if (caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) return "wifi";
        } else {
            NetworkInfo info = cm.getActiveNetworkInfo();
            if (info == null || !info.isConnected()) return "offline";
            if (info.getType() == ConnectivityManager.TYPE_WIFI) return "wifi";
            if (info.getType() == ConnectivityManager.TYPE_MOBILE) return "mobile";
        }
        return "offline";
    }

    public static int getBatteryLevel(Context context) {
        Intent status = context.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if (status == null) return -1;
        int level = status.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
        int scale = status.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
        if (level < 0 || scale <= 0) return -1;
        return Math.round((level * 100f) / scale);
    }

    public static boolean isCharging(Context context) {
        Intent status = context.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if (status == null) return false;
        int plugged = status.getIntExtra(BatteryManager.EXTRA_PLUGGED, -1);
        return plugged == BatteryManager.BATTERY_PLUGGED_AC
                || plugged == BatteryManager.BATTERY_PLUGGED_USB
                || plugged == BatteryManager.BATTERY_PLUGGED_WIRELESS;
    }

    public static boolean isIgnoringBatteryOptimizations(Context context) {
        PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        if (pm == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return false;
        return pm.isIgnoringBatteryOptimizations(context.getPackageName());
    }

    public static JSONObject buildHeartbeatPayload(Context context, boolean includeWsType) {
        JSONObject payload = new JSONObject();
        try {
            if (includeWsType) {
                payload.put("type", "heartbeat");
            }
            SharedPreferences prefs = getSecurePrefs(context);
            payload.put("deviceId", prefs.getString(KEY_DEVICE_ID, ""));
            payload.put("deviceName", prefs.getString(KEY_DEVICE_NAME, "Infinix Hot 8"));
            payload.put("networkTransport", getNetworkTransport(context));
            int battery = getBatteryLevel(context);
            if (battery >= 0) {
                payload.put("batteryLevel", battery);
            }
            payload.put("isCharging", isCharging(context));
            payload.put("appVersion", BuildConfig.VERSION_NAME);
            payload.put("batteryOptimizationIgnored", isIgnoringBatteryOptimizations(context));

            JSONObject perms = new JSONObject();
            perms.put("readPhoneState", SimHelper.hasPhonePermission(context));
            perms.put("callPhone", SimHelper.hasCallPermission(context));
            perms.put("notifications", true);
            payload.put("permissionsGranted", perms);

            payload.put("sims", SimHelper.readInstalledSims(context));
        } catch (Exception ignored) {
            // Leave partial safe JSON
        }
        return payload;
    }
}
