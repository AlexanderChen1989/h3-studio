"""H3 视频工坊 · FreeMemory — ComfyUI's /free at a chosen place in the queue.

ComfyUI applies /free (unload every model, drop the cached node outputs, collect garbage, empty the CUDA cache) when the
prompt it is running ends, however many prompts wait behind it. The platform queues a prompt of this node alone between
two jobs that load different models: the node raises the same flags /free raises, and the prompt worker applies them as
soon as this prompt ends, before it takes the next job.
"""
from __future__ import annotations

from server import PromptServer


class H3VFreeMemory:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"nonce": ("STRING", {"default": "", "tooltip": "Unique per queued free, so ComfyUI never serves it from its cache."})}}

    RETURN_TYPES = ()
    FUNCTION = "free"
    OUTPUT_NODE = True
    CATEGORY = "h3v"

    @classmethod
    def IS_CHANGED(cls, nonce):
        return float("nan")  # never equal to itself: always runs

    def free(self, nonce):
        queue = PromptServer.instance.prompt_queue
        queue.set_flag("unload_models", True)
        queue.set_flag("free_memory", True)
        return {}


NODE_CLASS_MAPPINGS = {"H3VFreeMemory": H3VFreeMemory}
NODE_DISPLAY_NAME_MAPPINGS = {"H3VFreeMemory": "H3V · Free Memory (queued)"}
