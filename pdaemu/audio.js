// The page's part in sound: starting the device's speaker and microphone when the Psion needs them.
// The sound itself goes straight between worker.js and speaker.js.

let context = null;
let speaker = null;
let microphone = null;
const needs = { sound: false, recording: false };
let connectToPsion = null;
let explain = null;
let playsSound = true;

/** `connect` gets the Psion's end of the sound, and `onNoMicrophone` is called if it can't be used. */
export function prepareAudio({ connect, onNoMicrophone }) {
  connectToPsion = connect;
  explain = onNoMicrophone;
  // Browsers only allow sound once the user has done something, and iOS stops it for a call.
  for (const type of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(type, () => { update(); }, true);
  document.addEventListener('visibilitychange', () => { update(); });
}

export function setPlaysSound(plays) {
  playsSound = plays;
  if (speaker) speaker.gain.gain.value = plays ? 1 : 0;
  update();
}
export function setSoundNeeded(isNeeded) { needs.sound = isNeeded; update(); }
export async function setRecording(isRecording) {
  needs.recording = isRecording;
  if (isRecording) await startMicrophone(); else stopMicrophone();
  update();
}

function choosePlayback() {
  // So the sound plays in Silent Mode too, as a Psion's would. Other browsers don't have this.
  if (navigator.audioSession) navigator.audioSession.type = needs.recording ? 'play-and-record' : 'playback';
}

/** One at a time, because each step waits for the device. */
let last = Promise.resolve();
function update() { last = last.then(change).catch(() => {}); return last; }

async function change() {
  // Only while there's something to hear, so that the user's music can play the rest of the time.
  const isNeeded = !document.hidden && ((needs.sound && playsSound) || needs.recording);
  if (!isNeeded) {
    if (context?.state === 'running') await context.suspend();
    return;
  }
  choosePlayback();
  if (!context) await create();
  // This may never finish without a tap, so nothing waits for it.
  if (context.state !== 'running') context.resume().catch(() => {});
}

async function create() {
  context = new AudioContext({ latencyHint: 'interactive' });
  // Tried now, while the tap that led here still counts.
  context.resume().catch(() => {});
  await context.audioWorklet.addModule('speaker.js');
  const node = new AudioWorkletNode(context, 'psion-speaker', { outputChannelCount: [1] });
  const gain = context.createGain();
  gain.gain.value = playsSound ? 1 : 0;
  node.connect(gain).connect(context.destination);
  speaker = { node, gain };
  const { port1, port2 } = new MessageChannel();
  node.port.postMessage(port1, [port1]);
  connectToPsion(port2);
  connectMicrophone();
}

async function startMicrophone() {
  try {
    choosePlayback();
    const stream = await navigator.mediaDevices.getUserMedia(
      { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    if (!needs.recording) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    microphone = { stream };
    connectMicrophone();
  } catch {
    // Without a microphone the Psion still works, and records silence.
    if (needs.recording) explain();
  }
}

function connectMicrophone() {
  if (!microphone || microphone.source || !speaker) return;
  microphone.source = context.createMediaStreamSource(microphone.stream);
  microphone.source.connect(speaker.node);
}

function stopMicrophone() {
  if (!microphone) return;
  microphone.source?.disconnect();
  for (const track of microphone.stream.getTracks()) track.stop();
  microphone = null;
}
