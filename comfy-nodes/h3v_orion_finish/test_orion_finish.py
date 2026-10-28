"""Tests for H3VOrionFinish, against a real Orion4D_FXMax (video-pc: ComfyUI's venv has torch and psutil). Run from a copy
of this directory outside custom_nodes:
    ORION4D=/data/ComfyUI/custom_nodes/Orion4D_FXMax /data/ComfyUI/.venv/bin/python -m unittest test_orion_finish
"""
from __future__ import annotations

import importlib.util
import json
import os
import sys
import threading
import time
import types
import unittest

import psutil
import torch

HERE = os.path.dirname(os.path.abspath(__file__))
# The platform's settings (src/lib/workflows/h3.ts ORION_CLARITY / ORION_TONE).
CLARITY = json.dumps({"version": 6, "node_type": "clarity", "preset": "Soft Portrait Clarity", "settings": {"mode_color": "Luma", "clarity_strength": -0.2, "clarity_radius": 24, "midtone_softness": 0.35, "mask_blur": 0, "mask_opacity": 1, "invert_mask": "No"}})
TONE = json.dumps({"version": 6, "node_type": "color_fx_dctl_tone_mapper", "preset": "Neutral Filmic", "settings": {"mode": "Cineon-ish", "exposure": 0, "contrast": 1, "pivot": 0.18, "highlight_rolloff": 1, "shadow_lift": 0, "black_floor": 0, "saturation": 0.9, "preserve_luminosity": True, "strength": 0.25, "clamp_output": True, "mask_blur": 0, "mask_opacity": 1, "invert_mask": "No"}})


def _load(name: str, path: str):
    spec = importlib.util.spec_from_file_location(name, os.path.join(path, "__init__.py"), submodule_search_locations=[path])
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


ORION = _load("orion4d_fxmax", os.environ["ORION4D"]).NODE_CLASS_MAPPINGS
FINISH = _load("h3v_orion_finish", HERE)


def _registry(mappings):
    sys.modules["nodes"] = types.SimpleNamespace(NODE_CLASS_MAPPINGS=mappings)


def _whole_batch(frames):
    clarity = ORION["Orion4D_FXMax_Clarity"]().apply(frames, "Soft Portrait Clarity", CLARITY)[0]
    return ORION["Orion4D_FXMax_DCTLToneMapper"]().apply(clarity, "Neutral Filmic", TONE)[0]


def _peak(fn):
    """fn's peak resident memory above what the process held before it, in bytes."""
    proc = psutil.Process()
    before = proc.memory_info().rss
    peak, done = [before], [False]

    def watch():
        while not done[0]:
            peak[0] = max(peak[0], proc.memory_info().rss)
            time.sleep(0.005)

    t = threading.Thread(target=watch, daemon=True)
    t.start()
    try:
        fn()
    finally:
        done[0] = True
        t.join()
    return peak[0] - before


class OrionFinishTest(unittest.TestCase):
    def setUp(self):
        _registry(ORION)

    def test_frames_come_out_as_the_whole_batch_nodes_make_them(self):
        torch.manual_seed(0)
        frames = torch.rand(10, 72, 128, 3)  # chunks of 3: 3 + 3 + 3 + 1
        (out,) = FINISH.H3VOrionFinish().finish(frames, CLARITY, TONE, 3)
        self.assertEqual(out.shape, (10, 72, 128, 3))
        self.assertEqual(out.dtype, torch.float32)
        torch.testing.assert_close(out, _whole_batch(frames), atol=1e-5, rtol=0)

    def test_peak_memory_is_a_few_copies_of_the_frames_not_the_whole_batch_working_set(self):
        frames = torch.rand(64, 368, 640, 3)
        copy = frames.numel() * 4
        ours = _peak(lambda: FINISH.H3VOrionFinish().finish(frames, CLARITY, TONE, 8))
        theirs = _peak(lambda: _whole_batch(frames))
        self.assertLess(ours, 4 * copy, f"ours {ours / copy:.1f} copies")
        self.assertGreater(theirs, 8 * copy, f"the measurement sees the whole-batch nodes at {theirs / copy:.1f} copies")

    def test_says_what_to_install_when_orion4d_is_missing(self):
        _registry({})
        with self.assertRaisesRegex(RuntimeError, "Orion4D_FXMax"):
            FINISH.H3VOrionFinish().finish(torch.rand(2, 8, 8, 3), CLARITY, TONE, 16)


if __name__ == "__main__":
    unittest.main()
