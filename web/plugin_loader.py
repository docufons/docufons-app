"""Discover first-party model plugins and load their backend extensions."""
import importlib
import json
import os


def load_plugins(root):
    plugin_root = os.path.join(root, "plugins")
    manifests = []
    if not os.path.isdir(plugin_root):
        return manifests
    for name in sorted(os.listdir(plugin_root)):
        folder = os.path.join(plugin_root, name)
        manifest_path = os.path.join(folder, "plugin.json")
        if not os.path.isfile(manifest_path):
            continue
        with open(manifest_path, "r", encoding="utf-8") as handle:
            manifest = json.load(handle)
        plugin_id = manifest.get("id")
        if not plugin_id or any(p.get("id") == plugin_id for p in manifests):
            raise RuntimeError("Plugin id is missing or duplicated: %s" % name)
        if int(manifest.get("apiVersion", 0)) != 1:
            raise RuntimeError("Unsupported plugin API version: %s" % name)
        entry = (manifest.get("frontend") or {}).get("entry")
        if not entry or not os.path.isfile(os.path.join(folder, entry)):
            raise RuntimeError("Plugin %s has no valid frontend entry" % name)
        if manifest.get("backend"):
            importlib.import_module(manifest["backend"])
        manifest["asset_root"] = folder
        script_name = entry.replace("\\", "/").removeprefix("frontend/")
        manifest["script_url"] = "/plugins/%s/frontend/%s" % (plugin_id, script_name)
        manifests.append(manifest)
    return manifests
