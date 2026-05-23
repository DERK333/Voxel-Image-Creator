/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/


/**
 * Extracts a complete HTML document from a string that might contain
 * conversational text, markdown code blocks, etc.
 */
export const extractHtmlFromText = (text: string): string => {
  if (!text) return "";

  // 1. Try to find a complete HTML document structure (most reliable)
  // Matches <!DOCTYPE html>...</html> or <html>...</html>, case insensitive, spanning multiple lines
  const htmlMatch = text.match(/(<!DOCTYPE html>|<html)[\s\S]*?<\/html>/i);
  if (htmlMatch) {
    return htmlMatch[0];
  }

  // 2. Fallback: Try to extract content from markdown code blocks if specific HTML tags weren't found
  const codeBlockMatch = text.match(/```(?:html)?\s*([\s\S]*?)```/);
  if (codeBlockMatch) {
    return codeBlockMatch[1].trim();
  }

  // 3. Return raw text if no structure is found (trim whitespace)
  return text.trim();
};

/**
 * Injects CSS into the HTML to hide common text elements (like loading screens,
 * info overlays, instructions)
 */
export const hideBodyText = (html: string): string => {
  const cssToInject = `
    <style>
      /* Hides common overlay IDs and classes used in Three.js examples and generated code */
      #info, #loading, #ui, #instructions, .label, .overlay, #description {
        display: none !important;
        opacity: 0 !important;
        pointer-events: none !important;
        visibility: hidden !important;
      }
      /* Ensure the body doesn't show selected text cursor interaction outside canvas */
      body {
        user-select: none !important;
      }
    </style>
  `;

  // Inject before closing head if possible, otherwise before closing body, or append
  if (html.toLowerCase().includes('</head>')) {
    return html.replace(/<\/head>/i, `${cssToInject}</head>`);
  }
  if (html.toLowerCase().includes('</body>')) {
    return html.replace(/<\/body>/i, `${cssToInject}</body>`);
  }
  return html + cssToInject;
};

/**
 * Injects exporter utilities, Three.js object interception hooks,
 * and postMessage event handlers into the generated HTML for export actions.
 */
export const injectExporter = (html: string): string => {
  const exporterScript = `
    <script>
      (function() {
        // Universal loader for exporter libraries
        function loadScript(url) {
          return new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = url;
            script.onload = resolve;
            script.onerror = reject;
            document.head.appendChild(script);
          });
        }

        function patchThree(threeInstance) {
          if (!threeInstance || threeInstance.__is_patched) return;
          threeInstance.__is_patched = true;

          const OriginalScene = threeInstance.Scene;
          if (OriginalScene) {
            threeInstance.Scene = function(...args) {
              const instance = new OriginalScene(...args);
              window.__three_scene = instance;
              return instance;
            };
            Object.assign(threeInstance.Scene, OriginalScene);
          }

          const OriginalRenderer = threeInstance.WebGLRenderer;
          if (OriginalRenderer) {
            threeInstance.WebGLRenderer = function(...args) {
              const instance = new OriginalRenderer(...args);
              window.__three_renderer = instance;
              return instance;
            };
            Object.assign(threeInstance.WebGLRenderer, OriginalRenderer);
          }

          const OriginalPersp = threeInstance.PerspectiveCamera;
          if (OriginalPersp) {
            threeInstance.PerspectiveCamera = function(...args) {
              const instance = new OriginalPersp(...args);
              window.__three_camera = instance;
              return instance;
            };
            Object.assign(threeInstance.PerspectiveCamera, OriginalPersp);
          }

          const OriginalOrtho = threeInstance.OrthographicCamera;
          if (OriginalOrtho) {
            threeInstance.OrthographicCamera = function(...args) {
              const instance = new OriginalOrtho(...args);
              window.__three_camera = instance;
              return instance;
            };
            Object.assign(threeInstance.OrthographicCamera, OriginalOrtho);
          }
        }

        // Apply Three.js constructor patches
        if (window.THREE) {
          patchThree(window.THREE);
        } else {
          let tempThree = undefined;
          Object.defineProperty(window, 'THREE', {
            configurable: true,
            enumerable: true,
            get: function() {
              return tempThree;
            },
            set: function(val) {
              tempThree = val;
              if (val) {
                patchThree(val);
              }
            }
          });
        }

        // Export listener
        window.addEventListener('message', async (event) => {
          if (event.data && event.data.type === 'EXPORT_SCENE') {
            const { format, filename } = event.data;
            try {
              if (!window.__three_scene || !window.__three_renderer || !window.__three_camera) {
                throw new Error("Three.js setup is still loading. Please wait a fraction of a second and try again!");
              }

              const downloadFile = (content, fileName, contentType) => {
                const a = document.createElement("a");
                const file = new Blob([content], { type: contentType });
                a.href = URL.createObjectURL(file);
                a.download = fileName;
                a.style.display = 'none';
                document.body.appendChild(a);
                a.click();
                setTimeout(() => {
                  document.body.removeChild(a);
                  URL.revokeObjectURL(a.href);
                }, 100);
              };

              if (format === 'gltf') {
                if (!window.THREE.GLTFExporter) {
                  await loadScript('https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/exporters/GLTFExporter.js');
                }
                const exporter = new window.THREE.GLTFExporter();
                exporter.parse(window.__three_scene, (gltf) => {
                  const output = JSON.stringify(gltf, null, 2);
                  downloadFile(output, filename + '.gltf', 'application/json');
                  window.parent.postMessage({ type: 'EXPORT_SUCCESS', format }, '*');
                }, (err) => {
                  throw err;
                }, { binary: false });
              } else if (format === 'obj') {
                if (!window.THREE.OBJExporter) {
                  await loadScript('https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/exporters/OBJExporter.js');
                }
                const exporter = new window.THREE.OBJExporter();
                const result = exporter.parse(window.__three_scene);
                downloadFile(result, filename + '.obj', 'text/plain');
                window.parent.postMessage({ type: 'EXPORT_SUCCESS', format }, '*');
              } else if (format === 'jpg') {
                // Ensure correct aspect elements render
                window.__three_renderer.render(window.__three_scene, window.__three_camera);
                const dataUrl = window.__three_renderer.domElement.toDataURL('image/jpeg', 0.95);
                const a = document.createElement("a");
                a.href = dataUrl;
                a.download = filename + '.jpg';
                a.style.display = 'none';
                document.body.appendChild(a);
                a.click();
                setTimeout(() => {
                  document.body.removeChild(a);
                }, 100);
                window.parent.postMessage({ type: 'EXPORT_SUCCESS', format }, '*');
              } else if (format === 'pdf') {
                if (!window.jspdf) {
                  await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
                }
                window.__three_renderer.render(window.__three_scene, window.__three_camera);
                const imgData = window.__three_renderer.domElement.toDataURL('image/jpeg', 0.95);
                const { jsPDF } = window.jspdf;
                const width = window.__three_renderer.domElement.width;
                const height = window.__three_renderer.domElement.height;
                const doc = new jsPDF({
                  orientation: width > height ? 'landscape' : 'portrait',
                  unit: 'px',
                  format: [width, height]
                });
                doc.addImage(imgData, 'JPEG', 0, 0, width, height);
                doc.save(filename + '.pdf');
                window.parent.postMessage({ type: 'EXPORT_SUCCESS', format }, '*');
              }
            } catch (err) {
              console.error("Export error inside iframe:", err);
              window.parent.postMessage({ type: 'EXPORT_ERROR', message: err.message }, '*');
            }
          }
        });
      })();
    </script>
  `;

  // Inject at the very beginning of the body or head so that it executes BEFORE Three.js script tags
  if (html.toLowerCase().includes('<head>')) {
    return html.replace(/<head>/i, `<head>${exporterScript}`);
  }
  if (html.toLowerCase().includes('<body>')) {
    return html.replace(/<body>/i, `<body>${exporterScript}`);
  }
  return exporterScript + html;
};

/**
 * Three.js scenes are often too zoomed out
 * Zooms the camera in by modifying the camera.position.set() call in the Three.js code.
 * This brings the camera closer to the center (0,0,0) by the specified factor.
 */
export const zoomCamera = (html: string, zoomFactor: number = 0.8): string => {
  // Regex to find camera.position.set(x, y, z)
  // It handles integer, float, and whitespace
  const regex = /camera\.position\.set\(\s*(-?\d*\.?\d+)\s*,\s*(-?\d*\.?\d+)\s*,\s*(-?\d*\.?\d+)\s*\)/g;

  return html.replace(regex, (match, x, y, z) => {
    const newX = parseFloat(x) * zoomFactor;
    const newY = parseFloat(y) * zoomFactor;
    const newZ = parseFloat(z) * zoomFactor;
    return `camera.position.set(${newX}, ${newY}, ${newZ})`;
  });
};
