package com.family.tasks;

import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;

/**
 * The app's "done" tick (src/lib/sound.ts playTick: two rising notes and a little sparkle),
 * made here so a task ticked off on a widget sounds the same while the app is closed.
 */
final class CompleteSound {
    private static final int RATE = 44100;

    private CompleteSound() {}

    static void play() {
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    short[] pcm = tick();
                    AudioTrack track = new AudioTrack.Builder()
                        .setAudioAttributes(new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build())
                        .setAudioFormat(new AudioFormat.Builder()
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setSampleRate(RATE)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                            .build())
                        .setBufferSizeInBytes(pcm.length * 2)
                        .setTransferMode(AudioTrack.MODE_STATIC)
                        .build();
                    track.write(pcm, 0, pcm.length);
                    track.play();
                    Thread.sleep(pcm.length * 1000L / RATE + 100);
                    track.release();
                } catch (Exception ignored) {
                    // No sound is fine.
                }
            }
        }).start();
    }

    /** The samples: the same notes, timing and volumes as the app's tick. */
    static short[] tick() {
        int total = (int) (RATE * 0.5);
        double[] mix = new double[total];
        beep(mix, 988, 0.0, 0.16, 0.22);
        beep(mix, 1319, 0.07, 0.34, 0.26);
        beep(mix, 2637, 0.07, 0.18, 0.06);
        short[] out = new short[total];
        for (int i = 0; i < total; i++) out[i] = (short) Math.max(-32767, Math.min(32767, mix[i] * 32767));
        return out;
    }

    /** A sine note that rises to `volume` in 20 ms and fades out by `dur` (exponential, as in Web Audio). */
    private static void beep(double[] mix, double freq, double at, double dur, double volume) {
        int start = (int) (at * RATE);
        int end = Math.min(mix.length, (int) ((at + dur) * RATE));
        double rise = 0.02;
        for (int i = start; i < end; i++) {
            double t = (double) (i - start) / RATE;
            double gain = t < rise
                ? 0.0001 * Math.pow(volume / 0.0001, t / rise)
                : volume * Math.pow(0.0001 / volume, (t - rise) / (dur - rise));
            mix[i] += gain * Math.sin(2 * Math.PI * freq * t);
        }
    }
}
