package com.aks.freecaller.bridge;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkRequest;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;

import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;

/**
 * Persistent foreground WebSocket & REST heartbeat bridge for Infinix Hot 8 (Android 9).
 * Handles Wi-Fi <-> Mobile Data transitions, automatic reconnect, real SIM reporting,
 * and explicitly authorized outgoing calls via TelecomManager.
 */
public class BridgeForegroundService extends Service {

    public static final String ACTION_STATUS_UPDATE = "com.aks.freecaller.bridge.STATUS_UPDATE";
    public static final String ACTION_SEND_HEARTBEAT = "com.aks.freecaller.bridge.SEND_HEARTBEAT";
    public static final String EXTRA_STATUS = "status";
    public static final String EXTRA_LAST_HEARTBEAT = "last_heartbeat";

    private static final String CHANNEL_ID = "aks_bridge_channel";
    private static final int NOTIFICATION_ID = 1008;
    private static final MediaType JSON_MEDIA = MediaType.get("application/json; charset=utf-8");

    private OkHttpClient httpClient;
    private WebSocket webSocket;
    private ConnectivityManager connectivityManager;
    private ConnectivityManager.NetworkCallback networkCallback;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private int reconnectAttempt = 0;
    private int heartbeatIntervalSec = 20;
    private boolean isStopping = false;
    private boolean isWsAuthenticated = false;
    private String lastHeartbeatLabel = "Never";

    private final Runnable heartbeatRunnable = new Runnable() {
        @Override
        public void run() {
            sendHeartbeat();
            handler.postDelayed(this, heartbeatIntervalSec * 1000L);
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        httpClient = new OkHttpClient.Builder()
                .pingInterval(25, TimeUnit.SECONDS)
                .connectTimeout(12, TimeUnit.SECONDS)
                .readTimeout(20, TimeUnit.SECONDS)
                .build();
        registerNetworkMonitor();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        isStopping = false;
        startForeground(NOTIFICATION_ID, buildNotification("Starting AKS SIM Bridge..."));

        if (intent != null && ACTION_SEND_HEARTBEAT.equals(intent.getAction())) {
            sendHeartbeat();
            return START_STICKY;
        }

        connectWebSocket();
        return START_STICKY;
    }

    private void registerNetworkMonitor() {
        connectivityManager = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (connectivityManager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(@NonNull Network network) {
                    handler.post(() -> {
                        if (isStopping) return;
                        if (isWsAuthenticated && webSocket != null) {
                            sendHeartbeat();
                        } else {
                            reconnectAttempt = 0;
                            connectWebSocket();
                        }
                    });
                }

                @Override
                public void onLost(@NonNull Network network) {
                    handler.post(() -> {
                        if (!isStopping) {
                            updateStatus("Network lost (" + DeviceTelemetry.getNetworkTransport(BridgeForegroundService.this) + ")");
                        }
                    });
                }
            };
            try {
                connectivityManager.registerNetworkCallback(new NetworkRequest.Builder().build(), networkCallback);
            } catch (Exception ignored) {
                networkCallback = null;
            }
        }
    }

    private void connectWebSocket() {
        if (isStopping) return;
        SharedPreferences prefs = DeviceTelemetry.getSecurePrefs(this);
        String baseUrl = prefs.getString(DeviceTelemetry.KEY_SERVER_URL, "");
        String deviceToken = prefs.getString(DeviceTelemetry.KEY_DEVICE_TOKEN, "");

        if (baseUrl == null || !baseUrl.startsWith("https://")
                || deviceToken == null || !deviceToken.startsWith("aks_dev_")) {
            updateStatus("Configure HTTPS gateway URL & device API key.");
            return;
        }

        if (webSocket != null) {
            try {
                webSocket.cancel();
            } catch (Exception ignored) {}
            webSocket = null;
        }
        isWsAuthenticated = false;

        String wsUrl = baseUrl.replaceAll("/+$", "")
                .replace("https://", "wss://") + "/ws";

        updateStatus("Connecting via " + DeviceTelemetry.getNetworkTransport(this).toUpperCase(Locale.US) + "...");
        Request request = new Request.Builder().url(wsUrl).build();
        webSocket = httpClient.newWebSocket(request, new WebSocketListener() {
            @Override
            public void onOpen(@NonNull WebSocket ws, @NonNull Response response) {
                reconnectAttempt = 0;
                updateStatus("Connected · Authenticating device...");
                try {
                    JSONObject auth = new JSONObject();
                    auth.put("type", "auth");
                    auth.put("role", "device");
                    auth.put("token", deviceToken);
                    ws.send(auth.toString());
                } catch (Exception ignored) {}
            }

            @Override
            public void onMessage(@NonNull WebSocket ws, @NonNull String text) {
                handleServerMessage(text);
            }

            @Override
            public void onClosed(@NonNull WebSocket ws, int code, @NonNull String reason) {
                isWsAuthenticated = false;
                stopHeartbeat();
                updateStatus("Disconnected (" + code + "). Reconnecting...");
                scheduleReconnect();
            }

            @Override
            public void onFailure(@NonNull WebSocket ws, @NonNull Throwable t, @Nullable Response response) {
                isWsAuthenticated = false;
                stopHeartbeat();
                updateStatus("Connection failed. Retrying...");
                scheduleReconnect();
            }
        });
    }

    private void handleServerMessage(String text) {
        try {
            JSONObject msg = new JSONObject(text);
            String type = msg.optString("type", "");

            if ("auth:ok".equals(type)) {
                isWsAuthenticated = true;
                heartbeatIntervalSec = Math.max(10, msg.optInt("heartbeatIntervalSec", 20));
                updateStatus("Live · " + BuildConfig.REGISTERED_DEVICE_NAME);
                startHeartbeat();
                return;
            }

            if ("heartbeat:ack".equals(type)) {
                lastHeartbeatLabel = new SimpleDateFormat("HH:mm:ss", Locale.US).format(new Date());
                updateStatus("Live · Heartbeat OK (" + DeviceTelemetry.getNetworkTransport(this) + ")");
                return;
            }

            if ("call:command".equals(type)) {
                String action = msg.optString("action", "");
                if ("dial".equals(action)) {
                    boolean consentConfirmed = msg.optBoolean("consentConfirmed", false);
                    String phone = msg.optString("phone", "");
                    int slotIndex = msg.optInt("slotIndex", 0);
                    String handleId = msg.optString("phoneAccountHandleId", "");

                    if (!consentConfirmed || phone.isEmpty()) {
                        emitCallEvent("rejected", phone, "Missing explicit authorization.");
                        return;
                    }

                    boolean ok = SimHelper.placeAuthorizedCall(this, phone, slotIndex, handleId);
                    emitCallEvent(
                            ok ? "initiated" : "failed",
                            phone,
                            ok ? "Call placed via TelecomManager." : "Check SIM availability and CALL_PHONE permission."
                    );
                } else if ("hangup".equals(action)) {
                    boolean ended = SimHelper.endActiveCall(this);
                    emitCallEvent(
                            ended ? "stopped" : "failed",
                            "",
                            ended ? "Call ended via TelecomManager." : "Ending call requires ANSWER_PHONE_CALLS on Android 9."
                    );
                }
            }
        } catch (Exception ignored) {}
    }

    private void sendHeartbeat() {
        JSONObject wsPayload = DeviceTelemetry.buildHeartbeatPayload(this, true);
        if (isWsAuthenticated && webSocket != null) {
            webSocket.send(wsPayload.toString());
        } else {
            sendRestHeartbeat();
        }
    }

    private void sendRestHeartbeat() {
        SharedPreferences prefs = DeviceTelemetry.getSecurePrefs(this);
        String baseUrl = prefs.getString(DeviceTelemetry.KEY_SERVER_URL, "");
        String deviceToken = prefs.getString(DeviceTelemetry.KEY_DEVICE_TOKEN, "");
        if (baseUrl == null || !baseUrl.startsWith("https://")
                || deviceToken == null || !deviceToken.startsWith("aks_dev_")) {
            return;
        }

        String endpoint = baseUrl.replaceAll("/+$", "") + "/api/device/heartbeat";
        JSONObject payload = DeviceTelemetry.buildHeartbeatPayload(this, false);
        Request request = new Request.Builder()
                .url(endpoint)
                .header("Authorization", "Bearer " + deviceToken)
                .post(RequestBody.create(payload.toString(), JSON_MEDIA))
                .build();

        httpClient.newCall(request).enqueue(new Callback() {
            @Override
            public void onFailure(@NonNull Call call, @NonNull java.io.IOException e) {
                handler.post(() -> updateStatus("REST heartbeat failed."));
            }

            @Override
            public void onResponse(@NonNull Call call, @NonNull Response response) {
                try (Response res = response) {
                    if (res.isSuccessful()) {
                        lastHeartbeatLabel = new SimpleDateFormat("HH:mm:ss", Locale.US).format(new Date());
                        handler.post(() -> updateStatus("REST Heartbeat OK (" + DeviceTelemetry.getNetworkTransport(BridgeForegroundService.this) + ")"));
                    } else {
                        int code = res.code();
                        handler.post(() -> updateStatus("Heartbeat rejected (HTTP " + code + ")"));
                    }
                }
            }
        });
    }

    private void emitCallEvent(String status, String phone, String note) {
        if (webSocket == null || !isWsAuthenticated) return;
        try {
            JSONObject evt = new JSONObject();
            evt.put("type", "call:event");
            JSONObject data = new JSONObject();
            data.put("status", status);
            data.put("number", phone);
            data.put("note", note);
            evt.put("data", data);
            webSocket.send(evt.toString());
        } catch (Exception ignored) {}
    }

    private void startHeartbeat() {
        handler.removeCallbacks(heartbeatRunnable);
        handler.post(heartbeatRunnable);
    }

    private void stopHeartbeat() {
        handler.removeCallbacks(heartbeatRunnable);
    }

    private void scheduleReconnect() {
        if (isStopping) return;
        reconnectAttempt++;
        long delaySec = Math.min(60, (long) Math.pow(2, Math.min(reconnectAttempt, 6)));
        handler.postDelayed(this::connectWebSocket, delaySec * 1000L);
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "AKS SIM Bridge Service",
                    NotificationManager.IMPORTANCE_LOW
            );
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) manager.createNotificationChannel(channel);
        }
    }

    private Notification buildNotification(String text) {
        Intent openIntent = new Intent(this, MainActivity.class);
        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
                : PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent pendingIntent = PendingIntent.getActivity(this, 0, openIntent, flags);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle("AKS SIM Bridge · Infinix Hot 8")
                .setContentText(text)
                .setSmallIcon(android.R.drawable.stat_sys_phone_call)
                .setContentIntent(pendingIntent)
                .setOngoing(true)
                .build();
    }

    private void updateStatus(String text) {
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager != null) {
            manager.notify(NOTIFICATION_ID, buildNotification(text));
        }
        Intent broadcast = new Intent(ACTION_STATUS_UPDATE);
        broadcast.setPackage(getPackageName());
        broadcast.putExtra(EXTRA_STATUS, text);
        broadcast.putExtra(EXTRA_LAST_HEARTBEAT, lastHeartbeatLabel);
        sendBroadcast(broadcast);
    }

    @Override
    public void onDestroy() {
        isStopping = true;
        isWsAuthenticated = false;
        stopHeartbeat();
        handler.removeCallbacksAndMessages(null);
        if (connectivityManager != null && networkCallback != null) {
            try {
                connectivityManager.unregisterNetworkCallback(networkCallback);
            } catch (Exception ignored) {}
        }
        if (webSocket != null) {
            webSocket.close(1000, "Service stopped");
            webSocket = null;
        }
        updateStatus("Service stopped");
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
