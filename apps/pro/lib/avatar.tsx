import { useCallback, useState } from "react";
import { Alert, Image, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { api, appendImage, photoUrl } from "./api";
import { useTheme } from "./theme";
import { Button, Card, ErrorText, P } from "./ui";

const initials = (name: string) => name.split(/\s+/).filter(Boolean).map((x) => x[0]).join("").slice(0, 2).toUpperCase() || "?";

/** The pro's profile photo, with buttons to take, choose or remove it. Uses POST/DELETE /me/avatar. */
export function ProfilePhoto({ fallbackName }: { fallbackName: string }) {
  const t = useTheme();
  const [url, setUrl] = useState<string | null>(null);
  const [name, setName] = useState(fallbackName);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useFocusEffect(useCallback(() => {
    api<{ user: { name: string | null; avatarUrl: string | null } }>("/me").then((m) => { setUrl(m.user.avatarUrl); if (m.user.name) setName(m.user.name); }).catch(() => {});
  }, []));

  async function pick(camera: boolean) {
    setErr("");
    if (camera) {
      const p = await ImagePicker.requestCameraPermissionsAsync();
      if (!p.granted) return setErr("Allow camera access in your phone’s settings, or choose a photo instead.");
    }
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.7 };
    const r = camera ? await ImagePicker.launchCameraAsync({ ...opts, cameraType: ImagePicker.CameraType.front }) : await ImagePicker.launchImageLibraryAsync(opts);
    if (r.canceled) return;
    const a = r.assets[0];
    const f = new FormData();
    appendImage(f, "photo", a.uri, a.mimeType === "image/png" ? "me.png" : "me.jpg");
    setBusy(true);
    try { setUrl((await api<{ avatarUrl: string }>("/me/avatar", { form: f })).avatarUrl); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  }
  function remove() {
    Alert.alert("Remove your photo?", "Your initials will show instead.", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: async () => {
        setBusy(true);
        try { await api("/me/avatar", { method: "DELETE" }); setUrl(null); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
      } },
    ]);
  }

  return (
    <Card>
      <View style={{ flexDirection: "row", gap: 14, alignItems: "center" }}>
        {url ? (
          <Image source={photoUrl(url)} accessibilityLabel="Your profile photo" style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: t.bg }} />
        ) : (
          <View accessibilityLabel="No profile photo yet" style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: t.bg, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: t.ink2, fontWeight: "700", fontSize: 24 }}>{initials(name)}</Text>
          </View>
        )}
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ color: t.ink, fontWeight: "700", fontSize: 16 }}>{name}</Text>
          <P muted small>{url ? "Customers and your business see this photo." : "Add a clear photo of your face so customers know who’s coming."}</P>
        </View>
      </View>
      <ErrorText>{err}</ErrorText>
      <Button kind="dark" busy={busy} title={url ? "Take a new photo" : "Take a photo"} onPress={() => pick(true)} />
      <Button kind="light" disabled={busy} title="Choose from library" onPress={() => pick(false)} />
      {url && <Button kind="light" disabled={busy} title="Remove photo" onPress={remove} />}
    </Card>
  );
}
