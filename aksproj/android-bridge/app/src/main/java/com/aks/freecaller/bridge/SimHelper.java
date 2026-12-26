package com.aks.freecaller.bridge;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.telecom.PhoneAccountHandle;
import android.telecom.TelecomManager;
import android.telephony.ServiceState;
import android.telephony.SignalStrength;
import android.telephony.SubscriptionInfo;
import android.telephony.SubscriptionManager;
import android.telephony.TelephonyManager;

import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.List;

/**
 * Native Android Dual SIM helper tailored for Infinix Hot 8 (Android 9 / API 28).
 * Reads real installed SIM cards using SubscriptionManager, TelephonyManager, and TelecomManager.
 * Never fabricates operator names or signal data.
 */
public final class SimHelper {

    private SimHelper() {}

    public static boolean hasPhonePermission(Context context) {
        return ContextCompat.checkSelfPermission(context, Manifest.permission.READ_PHONE_STATE)
                == PackageManager.PERMISSION_GRANTED;
    }

    public static boolean hasCallPermission(Context context) {
        return ContextCompat.checkSelfPermission(context, Manifest.permission.CALL_PHONE)
                == PackageManager.PERMISSION_GRANTED;
    }

    @SuppressLint("MissingPermission")
    public static JSONArray readInstalledSims(Context context) {
        JSONArray result = new JSONArray();
        boolean readPerm = hasPhonePermission(context);

        SubscriptionManager subManager = (SubscriptionManager)
                context.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE);
        TelephonyManager baseTel = (TelephonyManager)
                context.getSystemService(Context.TELEPHONY_SERVICE);
        TelecomManager telecom = (TelecomManager)
                context.getSystemService(Context.TELECOM_SERVICE);

        List<SubscriptionInfo> activeSubs = null;
        int defaultVoiceSubId = SubscriptionManager.INVALID_SUBSCRIPTION_ID;
        List<PhoneAccountHandle> accounts = null;

        if (readPerm && subManager != null) {
            try {
                activeSubs = subManager.getActiveSubscriptionInfoList();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    defaultVoiceSubId = SubscriptionManager.getDefaultVoiceSubscriptionId();
                }
            } catch (SecurityException ignored) {
                activeSubs = null;
            }
        }

        if (readPerm && telecom != null) {
            try {
                accounts = telecom.getCallCapablePhoneAccounts();
            } catch (SecurityException ignored) {
                accounts = null;
            }
        }

        for (int slotIndex = 0; slotIndex < 2; slotIndex++) {
            JSONObject obj = new JSONObject();
            String slotName = (slotIndex == 0) ? "SIM1" : "SIM2";
            try {
                obj.put("slot", slotName);
                obj.put("slotIndex", slotIndex);

                SubscriptionInfo matched = findBySlot(activeSubs, slotIndex);
                if (!readPerm) {
                    obj.put("isPresent", false);
                    obj.put("operatorName", JSONObject.NULL);
                    obj.put("networkAvailable", JSONObject.NULL);
                    obj.put("signalLevel", JSONObject.NULL);
                    obj.put("signalDbm", JSONObject.NULL);
                    obj.put("isDefaultVoice", false);
                    obj.put("deviceNote", "Grant READ_PHONE_STATE permission on Infinix Hot 8.");
                } else if (matched == null) {
                    obj.put("isPresent", false);
                    obj.put("subscriptionId", JSONObject.NULL);
                    obj.put("phoneAccountHandleId", JSONObject.NULL);
                    obj.put("operatorName", JSONObject.NULL);
                    obj.put("networkAvailable", false);
                    obj.put("networkType", JSONObject.NULL);
                    obj.put("signalLevel", JSONObject.NULL);
                    obj.put("signalDbm", JSONObject.NULL);
                    obj.put("isDefaultVoice", false);
                    obj.put("deviceNote", "No active SIM detected in slot " + (slotIndex + 1));
                } else {
                    int subId = matched.getSubscriptionId();
                    CharSequence carrier = matched.getCarrierName();
                    CharSequence display = matched.getDisplayName();
                    String operatorName = (carrier != null && carrier.length() > 0)
                            ? carrier.toString()
                            : (display != null ? display.toString() : null);

                    PhoneAccountHandle handle = matchPhoneAccount(accounts, matched, slotIndex);
                    TelephonyManager tm = (baseTel != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N)
                            ? baseTel.createForSubscriptionId(subId)
                            : baseTel;

                    Boolean networkAvailable = null;
                    String networkType = null;
                    Integer signalLevel = null;
                    Integer signalDbm = null;
                    String deviceNote = null;

                    if (tm != null) {
                        try {
                            ServiceState ss = tm.getServiceState();
                            if (ss != null) {
                                networkAvailable = (ss.getState() == ServiceState.STATE_IN_SERVICE);
                            }
                        } catch (SecurityException ignored) {
                            deviceNote = "ServiceState restricted by device policy.";
                        }

                        try {
                            networkType = mapNetworkType(tm.getNetworkType());
                        } catch (SecurityException ignored) {
                            networkType = null;
                        }

                        try {
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                                SignalStrength signal = tm.getSignalStrength();
                                if (signal != null) {
                                    signalLevel = signal.getLevel();
                                }
                            }
                        } catch (SecurityException ignored) {
                            deviceNote = "Signal level restricted without location permission on Android 9.";
                        }
                    }

                    obj.put("isPresent", true);
                    obj.put("subscriptionId", subId);
                    obj.put("phoneAccountHandleId", handle != null ? handle.getId() : JSONObject.NULL);
                    obj.put("operatorName", operatorName != null ? operatorName : JSONObject.NULL);
                    obj.put("networkAvailable", networkAvailable != null ? networkAvailable : JSONObject.NULL);
                    obj.put("networkType", networkType != null ? networkType : JSONObject.NULL);
                    obj.put("signalLevel", signalLevel != null ? signalLevel : JSONObject.NULL);
                    obj.put("signalDbm", signalDbm != null ? signalDbm : JSONObject.NULL);
                    obj.put("isDefaultVoice", subId == defaultVoiceSubId);
                    obj.put("deviceNote", deviceNote != null ? deviceNote : JSONObject.NULL);
                }
            } catch (Exception ignored) {
                // Keep safe partial JSON
            }
            result.put(obj);
        }
        return result;
    }

    private static SubscriptionInfo findBySlot(List<SubscriptionInfo> subs, int slotIndex) {
        if (subs == null) return null;
        for (SubscriptionInfo info : subs) {
            if (info.getSimSlotIndex() == slotIndex) return info;
        }
        return null;
    }

    private static PhoneAccountHandle matchPhoneAccount(
            List<PhoneAccountHandle> accounts,
            SubscriptionInfo info,
            int slotIndex
    ) {
        if (accounts == null || accounts.isEmpty()) return null;
        String subIdStr = String.valueOf(info.getSubscriptionId());
        String iccId = info.getIccId();

        for (PhoneAccountHandle handle : accounts) {
            String id = handle.getId();
            if (id != null && (id.equals(subIdStr) || id.contains(subIdStr)
                    || (iccId != null && !iccId.isEmpty() && id.equals(iccId)))) {
                return handle;
            }
        }
        // Fallback by index only when OEM uses slot ordering on dual-SIM Infinix/MediaTek
        if (slotIndex < accounts.size()) {
            return accounts.get(slotIndex);
        }
        return accounts.get(0);
    }

    @SuppressLint("MissingPermission")
    public static boolean placeAuthorizedCall(
            Context context,
            String phoneNumber,
            int slotIndex,
            String handleId
    ) {
        if (!hasCallPermission(context)) return false;
        TelecomManager telecom = (TelecomManager) context.getSystemService(Context.TELECOM_SERVICE);
        SubscriptionManager subManager = (SubscriptionManager)
                context.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE);
        if (telecom == null) return false;

        try {
            List<PhoneAccountHandle> accounts = telecom.getCallCapablePhoneAccounts();
            PhoneAccountHandle chosen = null;

            if (handleId != null && !handleId.isEmpty() && accounts != null) {
                for (PhoneAccountHandle h : accounts) {
                    if (handleId.equals(h.getId())) {
                        chosen = h;
                        break;
                    }
                }
            }

            if (chosen == null && subManager != null) {
                SubscriptionInfo info = findBySlot(subManager.getActiveSubscriptionInfoList(), slotIndex);
                if (info != null) {
                    chosen = matchPhoneAccount(accounts, info, slotIndex);
                }
            }

            if (chosen == null) return false;

            Bundle extras = new Bundle();
            extras.putParcelable(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, chosen);
            telecom.placeCall(Uri.fromParts("tel", phoneNumber, null), extras);
            return true;
        } catch (SecurityException e) {
            return false;
        }
    }

    @SuppressLint("MissingPermission")
    public static boolean endActiveCall(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return false;
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.ANSWER_PHONE_CALLS)
                != PackageManager.PERMISSION_GRANTED) {
            return false;
        }
        TelecomManager telecom = (TelecomManager) context.getSystemService(Context.TELECOM_SERVICE);
        if (telecom == null) return false;
        try {
            return telecom.endCall();
        } catch (SecurityException e) {
            return false;
        }
    }

    private static String mapNetworkType(int type) {
        switch (type) {
            case TelephonyManager.NETWORK_TYPE_LTE:
                return "LTE";
            case TelephonyManager.NETWORK_TYPE_HSPAP:
            case TelephonyManager.NETWORK_TYPE_HSPA:
            case TelephonyManager.NETWORK_TYPE_HSDPA:
            case TelephonyManager.NETWORK_TYPE_HSUPA:
                return "HSPA/3G";
            case TelephonyManager.NETWORK_TYPE_EDGE:
                return "EDGE";
            case TelephonyManager.NETWORK_TYPE_GPRS:
                return "GPRS";
            case TelephonyManager.NETWORK_TYPE_UMTS:
                return "UMTS";
            default:
                return "Unknown";
        }
    }
}
