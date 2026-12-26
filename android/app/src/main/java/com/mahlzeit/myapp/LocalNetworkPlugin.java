package com.mahlzeit.myapp;

import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.net.Inet6Address;
import java.net.InetAddress;

// Ab Android 17 (API 37) sind Verbindungen ins lokale Netz nur mit der Laufzeit-
// Berechtigung ACCESS_LOCAL_NETWORK moeglich, sonst laufen sie stumm in den
// Timeout. Gefragt wird nur, wenn der Host wirklich auf eine lokale Adresse
// zeigt — wer Home Assistant uebers Internet anspricht, sieht keinen Dialog.
@CapacitorPlugin(
    name = "LocalNetwork",
    permissions = @Permission(
        alias = LocalNetworkPlugin.ALIAS,
        strings = { "android.permission.ACCESS_LOCAL_NETWORK" }
    )
)
public class LocalNetworkPlugin extends Plugin {
    static final String ALIAS = "localNetwork";

    @PluginMethod
    public void ensureAccess(PluginCall call) {
        // Laeuft auf dem Plugin-Thread von Capacitor, DNS ist hier also erlaubt.
        if (Build.VERSION.SDK_INT < 37 || !isLocal(call.getString("host", ""))) {
            finish(call, true);
        } else if (getPermissionState(ALIAS) == PermissionState.GRANTED) {
            finish(call, true);
        } else {
            requestPermissionForAlias(ALIAS, call, "onPermissionResult");
        }
    }

    @PermissionCallback
    private void onPermissionResult(PluginCall call) {
        finish(call, getPermissionState(ALIAS) == PermissionState.GRANTED);
    }

    private static void finish(PluginCall call, boolean granted) {
        JSObject result = new JSObject();
        result.put("granted", granted);
        call.resolve(result);
    }

    private static boolean isLocal(String host) {
        if (host.endsWith(".local")) return true;
        try {
            for (InetAddress a : InetAddress.getAllByName(host)) {
                if (a.isSiteLocalAddress() || a.isLinkLocalAddress()) return true;
                // IPv6-ULA (fc00::/7) kennt isSiteLocalAddress nicht.
                if (a instanceof Inet6Address && (a.getAddress()[0] & 0xfe) == 0xfc) return true;
            }
        } catch (Exception e) {
            // Nicht aufloesbar: der eigentliche Request meldet dann den Netzfehler.
        }
        return false;
    }
}
