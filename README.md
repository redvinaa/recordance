# Recordance

A small, local-first iPhone camera app for recording while listening to your own audio through headphones. Preview the take, move the music earlier or later **relative to the recorded performance**, and export a video with that adjustment. Changing the slider while the preview plays changes the alignment immediately. Camera settings, countdown delay, music timing, the selected song and each song’s start offset are remembered on the device.

This is an early prototype. It has not yet been validated on every iPhone or iOS version. Audio, video and exporting remain on the device; the server only serves the app files. Song files must be accessible through the iPhone's Files picker; streaming-service offline downloads are generally not importable. The current take is held in memory, so leaving or reloading the page loses it. The selected song is stored in the browser on the device.

## Run on your computer

Requires Node.js 20 or newer; no packages need to be installed.

```sh
npm start
```

Open http://localhost:8443. Camera access on `localhost` is allowed without HTTPS. If your browser asks, allow camera access.

## Open on your iPhone over Wi-Fi

An iPhone requires a **trusted HTTPS connection** for camera access to a LAN address. Merely visiting the computer's HTTP address or accepting an untrusted certificate is not enough. One straightforward development setup is [mkcert](https://github.com/FiloSottile/mkcert). Both devices must be on the same network, and the computer's firewall must allow incoming TCP connections on port 8443.

1. Find your computer's LAN IPv4 address, for example `192.168.1.42`. Use your actual address in all the commands and URLs below.
2. Install mkcert on the computer following its instructions, then run:

   ```sh
   mkcert -install
   mkdir -p certs
   mkcert -key-file certs/local-key.pem -cert-file certs/local-cert.pem 192.168.1.42 localhost 127.0.0.1
   TLS_KEY=certs/local-key.pem TLS_CERT=certs/local-cert.pem npm start
   ```

3. Install the mkcert **root CA certificate** on your iPhone: find it using `mkcert -CAROOT`, transfer only the `rootCA.pem` certificate to the iPhone, and install the downloaded profile in Settings. Then enable full trust for it under **Settings → General → About → Certificate Trust Settings**. Never transfer or share `rootCA-key.pem`; it is the CA's private key. See [mkcert's mobile instructions](https://github.com/FiloSottile/mkcert#mobile-devices) and [Apple's certificate trust instructions](https://support.apple.com/en-us/102390).
4. Open `https://192.168.1.42:8443` in Safari on your iPhone, replacing the address with yours. Grant camera access. Safari's Share → Add to Home Screen can install the app as a standalone web app.

If your computer's IP changes, generate a new certificate for the new address. An HTTPS tunnel with a trusted public certificate is another option, but check its privacy and access settings before using one. Remove trust in the development CA from the phone when you no longer need it.

## Use

1. Connect your AirPods. Camera access is requested when the app opens, and the live preview starts automatically. Choose an audio file. Set **Start offset** to the desired position (up to 59m 59s); the ruler labels show minutes and seconds, then use the adjacent play button to preview from there; tap it again to stop.
2. Choose the front or back camera. The front camera can be mirrored; this applies to the live preview and saved video. The review uses native video controls and shows the unmirrored recording. Select a 0, 3 or 5 second start delay, then tap **Record**. The song starts when recording begins; tap **Cancel** during the countdown or **Stop** while recording. Allow motion access when prompted to show the level guide. If the prompt does not open, tap **Enable level** in the camera preview. Recording starts the song from the selected offset.
3. Play the preview. Drag the **Music timing** slider toward **Music earlier** or **Music later** while it plays; this moves the soundtrack relative to the captured video, rather than seeking to a fixed position in the song. Positive values delay the music; negative values play it earlier. The range is ±1 second, with finer control near zero. Music timing is enabled only when reviewing a take and never changes the song during recording. Tap the displayed value to reset it. At a boundary where the chosen offset would require audio before the song begins or after it ends, that part will be silent.
4. Tap **Save video**. The app processes the take locally without playing it through. The button shows a spinner and the save percentage, and **Record again** becomes **Cancel**. Tap **Cancel** to stop saving and keep the take for review or another save attempt. Keep the page open while it saves. Fast export requires Safari/iOS 26 or later with supported codecs. When finished, use the browser's download/share controls to save the file to Photos. The generated format depends on browser support.
5. Tap **Record again** to reopen the camera and make another take with the same song and timing setting. The camera is released while reviewing to reduce device load. After recording, the app attempts to prepare a seekable preview without re-encoding; the original is used if that preparation is unsupported.

For a quick sync check, record yourself clapping or making a visible gesture on a beat, then adjust while reviewing. Bluetooth latency, browser scheduling and long recordings can affect alignment; test short clips on your hardware first. The song is decoded once when selected. Recording, review, and export share those samples; recording starts them only after the countdown and does not apply the Music timing adjustment. Review and export apply the same signed timing adjustment. Music decoding and export use offline audio contexts, so they do not activate or change the output device. Review creates a fresh playback context on Play and recovers after output changes, interruptions, or returning to the app. The preview adjustment is approximate and the recording's starting alignment is measured in the browser, not calibrated against the actual AirPods output. This prototype does not guarantee frame-accurate sync, and the export may differ from preview due to iOS browser media limitations.

## Limitations

- Tested programmatically only; camera, Bluetooth latency, fast export, background behavior, and saving to Photos require testing on actual iPhone hardware.
- iOS Safari support for `MediaRecorder`, canvas capture and simultaneous audio routing varies by version. Errors are shown in the app. There is no native-app fallback yet.
- Export can consume substantial memory and battery, especially for long or high-resolution recordings. Keep the page open during export.
- Takes are not persisted. Browser storage can be cleared or evicted by iOS, in which case the song must be selected again. Saved songs are not included in the offline app cache.
- Recordings contain the song only, without microphone sound. Persistent takes and automatic Bluetooth latency measurement are not implemented.

## Jetson deployment

On the Jetson, the static files are in `~/recordance/public` and the `recordance` Docker container serves them at `http://127.0.0.1:8787`. Docker's `unless-stopped` restart policy brings it back after reboot. A Cloudflare Tunnel connector running on the Jetson can route `recordance.pigeo.online` to that local HTTP address. The connector must be installed and authenticated separately using Cloudflare's tunnel instructions; do not put its token in this repository. The hostname alone does not start a connector.

To update an existing deployment from a local checkout, copy `public/` to `~/recordance/` on the Jetson; the container mounts that directory read-only, so it serves updated files without rebuilding. The repository's Node server is used for local development, whereas the Jetson container uses an unprivileged Nginx server with a read-only filesystem.

Camera quality controls request the selected resolution and frame rate; the browser may choose different settings, which are shown when available. Export preserves the recorded dimensions and frame rate where supported. Mirroring requires video re-encoding.

The browser exporter is bundled from Mediabunny. Run `npm install` and `npm run build` after changing `src/fast-export.js`.

Use the camera icon to take a photo from the live camera preview. The selected delay and countdown beeps apply to both photos and videos. After taking a photo, tap the crossed-out camera button to return to the live preview, then tap again to take another; the photo button is disabled while reviewing a video. Photos are captured at the video preview resolution.
