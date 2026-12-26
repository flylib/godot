shader_type spatial;
render_mode cull_disabled, specular_disabled;
// Three flat tones of light, as in a cel drawing.
uniform vec4 tint : source_color = vec4(1.0);
void fragment() { ALBEDO = tint.rgb; }
void light() {
	float x = dot(NORMAL, LIGHT) * 0.5 + 0.5;
	float tone = mix(mix(0.47, 0.745, smoothstep(0.32, 0.345, x)), 1.0, smoothstep(0.655, 0.68, x));
	DIFFUSE_LIGHT += tone * ATTENUATION * LIGHT_COLOR / PI;
}
