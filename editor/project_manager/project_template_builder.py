"""Embeds the files of the project templates of the New Project dialog in the editor."""

from pathlib import Path

import methods

SKIPPED_SUFFIXES = (".uid", ".import", ".DS_Store")


def _get_folder(folder, prefix=""):
    """Returns (path in the new project, source path) pairs for all files in a folder."""
    return [
        (prefix + path.relative_to(folder).as_posix(), path)
        for path in sorted(folder.rglob("*"))
        if path.is_file() and not path.name.endswith(SKIPPED_SUFFIXES)
    ]


def get_templates(root):
    """Returns the files of each template. The settings in its project.godot are added to those of the new project."""
    integrations = Path(root) / "integrations"
    minigame = integrations / "threejs-minigame"
    addon = minigame / "demo" / "addons" / "wechat_lite"
    film = integrations / "film"
    return {
        "threejs": [
            ("main.tscn", minigame / "demo" / "scenes" / "robot.tscn"),
            ("game/tsconfig.json", addon / "game_template" / "tsconfig.json"),
            ("game/types/lite.d.ts", addon / "game_template" / "types" / "lite.d.ts"),
            *_get_folder(minigame / "project_template"),
            *_get_folder(addon, "addons/wechat_lite/"),
        ],
        "film_godot": _get_folder(film / "godot_template") + _get_folder(film / "shared"),
        "film_threejs": _get_folder(film / "threejs_template") + _get_folder(film / "shared"),
    }


def make_project_templates_header(target, source, env):
    # The first source is the list of paths, so that renaming a file triggers a rebuild too.
    templates = source[0].read()
    buffers = [methods.get_buffer(str(src)) for src in source[1:]]
    table = ""

    with methods.generated_wrapper(str(target[0])) as file:
        file.write("""\
struct ProjectTemplateFile {
	const char *path;
	int size;
};

struct ProjectTemplate {
	const char *name;
	const ProjectTemplateFile *files;
	int file_count;
	const unsigned char *compressed;
	int compressed_size;
	int uncompressed_size;
};
""")
        for template, names in templates:
            data, buffers = buffers[: len(names)], buffers[len(names) :]
            buffer = b"".join(data)
            compressed = methods.compress_buffer_zstd(buffer, env)
            file.write(f"\ninline constexpr ProjectTemplateFile _project_template_{template}_files[] = {{\n")
            for name, content in zip(names, data):
                file.write(f'\t{{ "{methods.to_escaped_cstring(name)}", {len(content)} }},\n')
            file.write(f"""\
}};

inline constexpr const unsigned char _project_template_{template}_compressed[] = {{
	{methods.format_buffer(compressed, 1)}
}};
""")
            prefix = f"_project_template_{template}"
            table += f'\t{{ "{template}", {prefix}_files, {len(names)}, {prefix}_compressed, {len(compressed)}, {len(buffer)} }},\n'
        file.write(f"\ninline constexpr ProjectTemplate _project_templates[] = {{\n{table}}};\n")
