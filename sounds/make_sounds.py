#!/usr/bin/env python3
"""Generates the monitor/defib sounds in this folder. Run: python3 make_sounds.py

Synthesised, not recorded, so there is no licence question and no
manufacturer's sound in the tool. Output is 16-bit mono WAV, which every
browser plays. Re-run after changing anything here; the .wav files are
committed so the page needs no build step.

Alarm patterns follow the IEC 60601-1-8 shape: a pulse is a fundamental
plus harmonics (the standard asks for at least four, which is what makes a
monitor alarm cut through a room rather than sounding like a sine-wave
beep), high priority is a 10-pulse burst (3 + 2, pause, 3 + 2) and medium
priority a 3-pulse burst. The repeat interval between bursts is applied by
the page, not baked into the file. Not a conformance claim: the timings are
inside the standard's ranges, but nothing here has been measured against it.
"""
import math, struct, wave, os

RATE = 22050
HERE = os.path.dirname(os.path.abspath(__file__))


def write(name, samples):
    path = os.path.join(HERE, name)
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(b''.join(struct.pack('<h', max(-32767, min(32767, int(s * 32767)))) for s in samples))
    print(name, len(samples) / RATE, 's')


def silence(sec):
    return [0.0] * int(sec * RATE)


def pulse(freq, sec, vol=0.5, harmonics=(1, 0.6, 0.45, 0.3, 0.2), attack=0.012, release=0.02):
    """One alarm pulse: fundamental + harmonics, short linear attack/release so it doesn't click."""
    n = int(sec * RATE)
    norm = sum(harmonics)
    out = []
    for i in range(n):
        t = i / RATE
        env = min(1.0, t / attack, (sec - t) / release)
        s = sum(a * math.sin(2 * math.pi * freq * (k + 1) * t) for k, a in enumerate(harmonics))
        out.append(vol * env * s / norm)
    return out


def burst(pattern):
    out = []
    for item in pattern:
        out += silence(item[1]) if item[0] == 'gap' else pulse(*item[1:])
    return out


# High priority: 3 + 2 pulses, pause, 3 + 2. ~150 ms pulses, ~100 ms spacing.
HI_F = 880
p = ('p', HI_F, 0.15, 0.55)
g = ('gap', 0.1)
hi_half = [p, g, p, g, p, ('gap', 0.25), p, g, p]
write('alarm_high.wav', burst(hi_half + [('gap', 0.6)] + hi_half))

# Medium priority: 3 pulses, lower and slower.
MED_F = 660
q = ('p', MED_F, 0.2, 0.45)
write('alarm_medium.wav', burst([q, ('gap', 0.15), q, ('gap', 0.15), q]))

# Defib charging: a rising whine. 6 s long; the page starts it part-way in so
# it finishes when the charge does, whatever energy was selected.
def sweep(f0, f1, sec, vol=0.35):
    n = int(sec * RATE)
    out, phase = [], 0.0
    for i in range(n):
        frac = i / n
        f = f0 * (f1 / f0) ** frac
        phase += 2 * math.pi * f / RATE
        env = min(1.0, i / (0.02 * RATE))
        out.append(vol * env * (0.7 * math.sin(phase) + 0.3 * math.sin(2 * phase)))
    return out

write('defib_charging.wav', sweep(300, 1400, 6.0))

# Charged: a steady two-part warble, looped by the page until shock/disarm.
write('defib_charged.wav', pulse(1400, 0.35, 0.4, (1, 0.3)) + silence(0.05) + pulse(1250, 0.35, 0.4, (1, 0.3)) + silence(0.05))

# Shock delivered: a short, low thud with a click on the front.
def thud(sec=0.35):
    n = int(sec * RATE)
    out = []
    for i in range(n):
        t = i / RATE
        env = math.exp(-t * 14)
        click = math.exp(-t * 400) * 0.6
        out.append(0.8 * env * math.sin(2 * math.pi * (90 - 40 * t / sec) * t) + click * (1 if (i // 3) % 2 else -1))
    return out

write('defib_shock.wav', thud())

# Disarmed (manual Discharge or the 60 s auto-disarm): a falling two-tone.
write('defib_disarm.wav', pulse(900, 0.12, 0.4, (1, 0.3)) + pulse(600, 0.18, 0.4, (1, 0.3)))
