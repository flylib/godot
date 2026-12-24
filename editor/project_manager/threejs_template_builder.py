"""Embeds the files of a new Three.js project in the editor."""

from pathlib import Path

import methods

SKIPPED_SUFFIXES = (".uid", ".import", ".DS_Store")


def get_files(root):
    """Returns (path in the new project, source path) pairs."""
    source = Path(root) / "integrations" / "threejs-minigame"
    addon = source / "demo" / "addons" / "wechat_lite"
    code = addon / "game_template"
    files = [
        ("export_presets.cfg", source / "project_template" / "export_presets.cfg"),
        ("main.tscn", source / "demo" / "scenes" / "robot.tscn"),
        ("game/main.ts", source / "project_template" / "game" / "main.ts"),
        ("game/tsconfig.json", code / "tsconfig.json"),
        ("game/types/lite.d.ts", code / "types" / "lite.d.ts"),
    ]
    for path in sorted(addon.rglob("*")):
        if path.is_file() and not path.name.endswith(SKIPPED_SUFFIXES):
            files.append((f"addons/wechat_lite/{path.relative_to(addon).as_posix()}", path))
    return files


def make_threejs_template_header(target, source, env):
    # The first source is the list of paths, so that renaming a file triggers a rebuild too.
    names = source[0].read()
    buffers = [methods.get_buffer(str(src)) for src in source[1:]]
    buffer = b"".join(buffers)
    compressed = methods.compress_buffer_zstd(buffer, env)

    with methods.generated_wrapper(str(target[0])) as file:
        file.write("""\
struct ThreeJSTemplateFile {
	const char *path;
	int size;
};

inline constexpr ThreeJSTemplateFile _threejs_template_files[] = {
""")
        for name, data in zip(names, buffers):
            file.write(f'\t{{ "{methods.to_escaped_cstring(name)}", {len(data)} }},\n')
        file.write(f"""\
}};

inline constexpr int _threejs_template_compressed_size = {len(compressed)};
inline constexpr int _threejs_template_uncompressed_size = {len(buffer)};
inline constexpr const unsigned char _threejs_template_compressed[] = {{
	{methods.format_buffer(compressed, 1)}
}};
""")
