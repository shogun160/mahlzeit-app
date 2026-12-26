// Bridge zu LocalNetworkPlugin.java: fragt ab Android 17 einmalig nach dem
// Zugriff aufs lokale Netz, falls der Host dort liegt. Android nennt die
// Berechtigung im Dialog "Geraete in der Naehe".

import { Capacitor, registerPlugin } from '@capacitor/core';

const localNetwork = registerPlugin('LocalNetwork');

// Nach einem Nein im selben App-Lauf nicht nochmal fragen — der Auto-Abruf
// wuerde den Dialog sonst bei jedem Versuch wieder oeffnen.
let denied = false;
// Parallele Requests teilen sich eine laufende Abfrage.
let pending = null;

export async function ensureLocalNetwork(url) {
  if (!Capacitor.isNativePlatform()) return true;
  if (denied) return false;
  pending ??= localNetwork
    .ensureAccess({ host: new URL(url).hostname.replace(/^\[|\]$/g, '') })
    .finally(() => { pending = null; });
  const { granted } = await pending;
  denied = !granted;
  return granted;
}
