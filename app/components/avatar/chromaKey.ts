// Draws the avatar video onto a canvas and turns the green
// background (#00b140, the colour behind the photo uploaded to Anam) into
// transparency, so the page shows through. WebRTC video has no alpha channel,
// so this keying is the only way to get a background-free avatar.

const VERTEX = `
attribute vec2 position;
varying vec2 uv;
void main() {
  uv = vec2((position.x + 1.0) / 2.0, (1.0 - position.y) / 2.0);
  gl_Position = vec4(position, 0.0, 1.0);
}`;

// "Greenness" is how far green rises above the other two channels: skin, hair
// and the grey sweater stay near or below zero, the backdrop sits around 0.44.
// The ramp softens the edge; the spill step pulls green fringes back to grey.
const FRAGMENT = `
precision mediump float;
uniform sampler2D frame;
varying vec2 uv;
void main() {
  vec4 colour = texture2D(frame, uv);
  float other = max(colour.r, colour.b);
  float greenness = colour.g - other;
  float alpha = 1.0 - smoothstep(0.10, 0.28, greenness);
  vec3 rgb = colour.rgb;
  if (rgb.g > other) rgb.g = mix(rgb.g, other, 0.85);
  gl_FragColor = vec4(rgb * alpha, alpha);
}`;

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) ?? 'shader');
  }
  return shader;
}

// Returns a stop function, or null when WebGL is unavailable (the caller then
// shows the raw video, green background included).
export function startChromaKey(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement
): (() => void) | null {
  const gl = canvas.getContext('webgl', {premultipliedAlpha: true, alpha: true});
  if (!gl) return null;

  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  gl.useProgram(program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW
  );
  const position = gl.getAttribLocation(program, 'position');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  let stopped = false;
  let handle = 0;
  const useFrameCallback = 'requestVideoFrameCallback' in video;

  const draw = () => {
    if (stopped) return;
    if (video.videoWidth > 0) {
      if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        gl.viewport(0, 0, canvas.width, canvas.height);
      }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    schedule();
  };
  const schedule = () => {
    handle = useFrameCallback
      ? video.requestVideoFrameCallback(draw)
      : requestAnimationFrame(draw);
  };
  schedule();

  return () => {
    stopped = true;
    if (useFrameCallback) video.cancelVideoFrameCallback(handle);
    else cancelAnimationFrame(handle);
  };
}
