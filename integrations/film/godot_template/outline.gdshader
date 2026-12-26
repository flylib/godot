shader_type spatial;
render_mode unshaded, cull_front, shadows_disabled;
uniform vec4 ink : source_color = vec4(0.2, 0.12, 0.16, 1.0);
uniform float width = 0.0022;
void vertex() {
	vec4 clip = PROJECTION_MATRIX * MODELVIEW_MATRIX * vec4(VERTEX, 1.0);
	vec2 n = (PROJECTION_MATRIX * vec4(MODELVIEW_NORMAL_MATRIX * NORMAL, 0.0)).xy;
	clip.xy += n / max(length(n), 0.0001) * width * clip.w;
	POSITION = clip;
}
void fragment() { ALBEDO = ink.rgb; }
