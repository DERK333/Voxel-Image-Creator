/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/


import { GoogleGenAI, Modality } from "@google/genai";
import { extractHtmlFromText } from "../utils/html";

// Initialize Gemini Client
const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

export const IMAGE_SYSTEM_PROMPT = "Generate an isolated object/scene on a simple background.";
export const VOXEL_PROMPT = "I have provided an image. Code a beautiful voxel art scene inspired by this image. Write threejs code as a single-page.";

export const generateImage = async (prompt: string, aspectRatio: string = '1:1', optimize: boolean = true): Promise<string> => {
  try {
    let finalPrompt = prompt;

    // Apply the shortened optimization prompt if enabled
    if (optimize) {
      finalPrompt = `${IMAGE_SYSTEM_PROMPT}\n\nSubject: ${prompt}`;
    }

    // Note: gemini-2.5-flash-image now supports multiple aspect ratios.
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash-image',
      contents: {
        parts: [
          {
            text: finalPrompt,
          },
        ],
      },
      config: {
        responseModalities: [
            'IMAGE',
        ],
        imageConfig: {
          aspectRatio: aspectRatio,
        },
      },
    });

    const part = response.candidates?.[0]?.content?.parts?.[0];
    if (part && part.inlineData) {
        const base64ImageBytes = part.inlineData.data;
        const mimeType = part.inlineData.mimeType || 'image/png';
        return `data:${mimeType};base64,${base64ImageBytes}`;
    } else {
      throw new Error("No image generated.");
    }
  } catch (error) {
    console.error("Image generation failed:", error);
    throw error;
  }
};

export const enhancePrompt = async (simplePrompt: string): Promise<string> => {
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash',
      contents: `You are an expert prompt engineer for 3D designs and voxel art. Take the following simple description and enhance it into a highly detailed, descriptive creative prompt optimized for 22D and 3D voxel art generation. Specify crisp colors, volumetric lighting, rich retro assets, and distinct structures. Respond ONLY with the final expanded prompt description under 60 words. No conversational chatter or wrapping quotes.

Simple prompt: "${simplePrompt}"`,
    });
    return response.text?.trim() || simplePrompt;
  } catch (error) {
    console.error("Prompt enhancement failed:", error);
    return simplePrompt;
  }
};

export const generateVoxelSceneDirect = async (
  prompt: string,
  voxelStyle: string = 'Smooth/Organic',
  voxelResolution: string = 'Medium 64x64',
  voxelBgColor: string = '#0a0a0a',
  voxelMaterial: string = 'Matte',
  voxelAutoRotate: boolean = false,
  onThoughtUpdate?: (thought: string) => void
): Promise<string> => {
  let fullHtml = "";

  const getStylePrompt = () => {
    let promptText = `Generate a fully functional, highly detailed 3D voxel scene representing: "${prompt}". Code the complete Three.js scene from scratch. Use OrbitControls for 360 rotation, custom voxel meshes (made of grouped cubical blocks or voxel assemblies), and beautiful volumetric lighting with soft directional shadows.`;

    if (voxelAutoRotate) {
      promptText += " Enable 'Auto-Rotate' in the Three.js OrbitControls so that the scene continuously and slowly rotates automatically (set controls.autoRotate = true and call controls.update() in the requestAnimationFrame render block).";
    } else {
      promptText += " Disable continuous automatic rotation in the OrbitControls (set controls.autoRotate = false and do not automatically rotate the objects, maintaining a static scene until manually rotated).";
    }

    switch (voxelStyle) {
      case 'Smooth/Organic':
        promptText += " Make the voxel scene specifically in a 'Smooth/Organic' style. Optimize three.js geometry and material configurations to create smooth curved shapes, organic rounded structures, and soft color gradients/intersections.";
        break;
      case 'Sharp/Blocky':
        promptText += " Make the voxel scene specifically in a 'Sharp/Blocky' style. Use classic rigid, sharp edge-aligned cube geometries with distinct boundaries, perfect alignment to an integer coordinates grid, and clean blocky layouts.";
        break;
      case 'Low-Poly':
        promptText += " Make the voxel scene specifically in a 'Low-Poly' style. Design with angular, low-polygon mesh structures, flat-shaded surfaces, distinct geometric facet groups, and minimal vertex/triangle counts.";
        break;
      default:
        promptText += ` Make the voxel scene in a '${voxelStyle}' style.`;
    }

    switch (voxelResolution) {
      case 'Small 32x32':
        promptText += " Utilize a lightweight, low-density grid layout mimicking a classic 32x32x32 retro pixel art feeling, keeping individual voxel cubes relatively prominent.";
        break;
      case 'Medium 64x64':
        promptText += " Use a medium-density 64x64x64 grid layout to represent the scene with standard balanced voxel detail.";
        break;
      case 'Large 128x128':
        promptText += " Construct a highly detailed, high-density 128x128x128 voxel grid structure allowing for rich textures and smaller voxel increments.";
        break;
      case 'Avatar / Profile Picture (1:1)':
        promptText += " Sized and framed specifically to fit an elegant social media avatar or circular profile icon. Align subject centrally in a 1:1 camera frame with clean margins.";
        break;
      case 'Facebook Cover Banner (Wide)':
        promptText += " Sized and formatted precisely for a Facebook cover banner. Use a panoramic landscape layout with wide horizontal spacing.";
        break;
      case 'Social Media Banner (16:9)':
        promptText += " Use a 16:9 panoramic widescreen background layout beautifully suited for social media template headers.";
        break;
      default:
        promptText += ` Set the voxel density and layout framing to suit '${voxelResolution}' size and grid configuration.`;
    }

    promptText += ` Set the custom background color of the Three.js scene (renderer clearColor, body css background, scene.background, etc.) to the hex color ${voxelBgColor} precisely. Make sure all light sources, fog, and shadow/contrast settings are balanced nicely with this chosen background color. Ensure objects remain perfectly visible against it.`;

    switch (voxelMaterial) {
      case 'Matte':
        promptText += " Important: Apply a 'Matte' finish to all voxels / materials. In the Three.js Material (e.g. MeshStandardMaterial) definitions, write code specifying a high roughness (around 0.85 to 1.0) and low-to-zero metalness (around 0.0 to 0.05) so surfaces are soft and completely non-reflective.";
        break;
      case 'Glossy':
        promptText += " Important: Apply a 'Glossy' finish to all voxels / materials. In the Three.js Material (e.g. MeshStandardMaterial) definitions, write code specifying a very low roughness (around 0.05 to 0.15) and low-to-zero metalness (around 0.0 to 0.05) to create sleek, highly reflective, polished plastic-like surfaces with stellar shiny highlights and glossy finish.";
        break;
      case 'Metallic':
        promptText += " Important: Apply a 'Metallic' finish to all voxels / materials. In the Three.js Material (e.g. MeshStandardMaterial) definitions, write code specifying a very high metalness (around 0.8 to 1.0) and low-to-medium roughness (around 0.15 to 0.3) so surfaces look like polished metal reflections with strong specular specularities.";
        break;
      default:
        promptText += ` Apply a '${voxelMaterial}' finish which defines corresponding standard material properties.`;
    }

    promptText += " Return only the final ready-to-render single-page HTML with embedded JavaScript inside <script> tags. Do not put backticks around the code and do not include explanations.";
    return promptText;
  };

  const voxelPromptText = getStylePrompt();

  try {
    const response = await ai.models.generateContentStream({
      model: 'gemini-3-pro-preview',
      contents: voxelPromptText,
      config: {
        thinkingConfig: {
          includeThoughts: true,
        },
      },
    });

    for await (const chunk of response) {
      const candidates = chunk.candidates;
      if (candidates && candidates[0] && candidates[0].content && candidates[0].content.parts) {
        for (const part of candidates[0].content.parts) {
          const p = part as any;
          if (p.thought) {
            if (onThoughtUpdate && p.text) {
              onThoughtUpdate(p.text);
            }
          } else {
            if (p.text) {
              fullHtml += p.text;
            }
          }
        }
      }
    }

    return extractHtmlFromText(fullHtml);
  } catch (error) {
    console.error("Direct Voxel scene generation failed:", error);
    throw error;
  }
};

export const generateVoxelScene = async (
  imageBase64: string, 
  voxelStyle: string = 'Smooth/Organic',
  voxelResolution: string = 'Medium 64x64',
  voxelBgColor: string = '#0a0a0a',
  voxelMaterial: string = 'Matte',
  voxelAutoRotate: boolean = false,
  onThoughtUpdate?: (thought: string) => void
): Promise<string> => {
  // Extract the base64 data part if it includes the prefix
  const base64Data = imageBase64.split(',')[1] || imageBase64;
  
  // Extract MIME type from the data URL if present, otherwise default to jpeg
  const mimeMatch = imageBase64.match(/^data:(.*?);base64,/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';

  let fullHtml = "";

  // Customize prompt instructions based on the selected voxel style and resolution
  const getStylePrompt = () => {
    let promptText = VOXEL_PROMPT;

    if (voxelAutoRotate) {
      promptText += " Enable 'Auto-Rotate' in the Three.js OrbitControls so that the scene continuously and slowly rotates automatically (set controls.autoRotate = true and call controls.update() in the requestAnimationFrame render block).";
    } else {
      promptText += " Disable continuous automatic rotation in the OrbitControls (set controls.autoRotate = false and do not automatically rotate the objects, maintaining a static scene until manually rotated).";
    }

    // Voxel Style Instructions
    switch (voxelStyle) {
      case 'Smooth/Organic':
        promptText += " Make the voxel scene specifically in a 'Smooth/Organic' style. Optimize three.js geometry and material configurations to create smooth curved shapes, organic rounded structures, and soft color gradients/intersections.";
        break;
      case 'Sharp/Blocky':
        promptText += " Make the voxel scene specifically in a 'Sharp/Blocky' style. Use classic rigid, sharp edge-aligned cube geometries with distinct boundaries, perfect alignment to an integer coordinates grid (x, y, z), and clean blocky layouts.";
        break;
      case 'Low-Poly':
        promptText += " Make the voxel scene specifically in a 'Low-Poly' style. Design with angular, low-polygon mesh structures, flat-shaded surfaces, distinct geometric facet groups, and minimal vertex/triangle counts.";
        break;
      default:
        promptText += ` Make the voxel scene in a '${voxelStyle}' style.`;
    }

    // Voxel Resolution / Framing / Sizing Instructions
    switch (voxelResolution) {
      case 'Small 32x32':
        promptText += " Utilize a lightweight, low-density grid layout mimicking a classic 32x32x32 retro pixel art feeling, keeping individual voxel cubes relatively prominent and keeping code lightweight.";
        break;
      case 'Medium 64x64':
        promptText += " Use a medium-density 64x64x64 grid layout to represent the scene with standard balanced voxel detail and solid, clean layout density.";
        break;
      case 'Large 128x128':
        promptText += " Construct a highly detailed, high-density 128x128x128 voxel grid structure allowing for rich textures, intricate features, and smaller individual voxel increments.";
        break;
      case 'Avatar / Profile Picture (1:1)':
        promptText += " Sized and framed specifically to fit an elegant social media avatar or circular profile icon. Align the main subject centrally in a 1:1 camera frame, with clean negative space on the margins, ensuring it remains recognizable even when cropped. Make a vibrant central character or focal point.";
        break;
      case 'Facebook Cover Banner (Wide)':
        promptText += " Sized and formatted precisely for a Facebook cover banner. Use a panoramic landscape layout with wide horizontal spacing (wide aspect ratio), and align the main creative details horizontally to prevent being obscured by social profile details on the left.";
        break;
      case 'Social Media Banner (16:9)':
        promptText += " Use a 16:9 panoramic widescreen background layout beautifully suited for social media template headers, landscape wallpaper, or channel banners. Spread the content across a elegant scenic panoramic field.";
        break;
      default:
        promptText += ` Set the voxel density and layout framing to suit '${voxelResolution}' size and grid configuration.`;
    }

    // Custom Background Color
    promptText += ` Set the custom background color of the Three.js scene (renderer clearColor, body css background, scene.background, etc.) to the hex color ${voxelBgColor} precisely. Make sure all light sources, fog (if any), and shadow/contrast settings are balanced nicely with this chosen background color. Ensure objects remain perfectly visible against it.`;

    switch (voxelMaterial) {
      case 'Matte':
        promptText += " Important: Apply a 'Matte' finish to all voxels / materials. In the Three.js Material (e.g. MeshStandardMaterial) definitions, write code specifying a high roughness (around 0.85 to 1.0) and low-to-zero metalness (around 0.0 to 0.05) so surfaces are soft and completely non-reflective.";
        break;
      case 'Glossy':
        promptText += " Important: Apply a 'Glossy' finish to all voxels / materials. In the Three.js Material (e.g. MeshStandardMaterial) definitions, write code specifying a very low roughness (around 0.05 to 0.15) and low-to-zero metalness (around 0.0 to 0.05) to create sleek, highly reflective, polished plastic-like surfaces with stellar shiny highlights and glossy finish.";
        break;
      case 'Metallic':
        promptText += " Important: Apply a 'Metallic' finish to all voxels / materials. In the Three.js Material (e.g. MeshStandardMaterial) definitions, write code specifying a very high metalness (around 0.8 to 1.0) and low-to-medium roughness (around 0.15 to 0.3) so surfaces look like polished metal reflections with strong specular specularities.";
        break;
      default:
        promptText += ` Apply a '${voxelMaterial}' finish which defines corresponding standard material properties.`;
    }

    return promptText;
  };

  const voxelPromptText = getStylePrompt();

  try {
    // Using gemini-3-pro-preview for complex code generation with thinking
    const response = await ai.models.generateContentStream({
      model: 'gemini-3-pro-preview',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: mimeType,
              data: base64Data
            }
          },
          {
            text: voxelPromptText
          }
        ]
      },
      config: {
        thinkingConfig: {
          includeThoughts: true,
        },
      },
    });

    for await (const chunk of response) {
      const candidates = chunk.candidates;
      if (candidates && candidates[0] && candidates[0].content && candidates[0].content.parts) {
        for (const part of candidates[0].content.parts) {
          // Cast to any to access 'thought' property if not in current type definition
          const p = part as any;
          
          if (p.thought) {
            if (onThoughtUpdate && p.text) {
              onThoughtUpdate(p.text);
            }
          } else {
            if (p.text) {
              fullHtml += p.text;
            }
          }
        }
      }
    }

    return extractHtmlFromText(fullHtml);

  } catch (error) {
    console.error("Voxel scene generation failed:", error);
    throw error;
  }
};
