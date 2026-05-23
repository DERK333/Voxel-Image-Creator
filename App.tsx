/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/


import React, { useState, useRef, useEffect } from 'react';
import { generateImage, generateVoxelScene, enhancePrompt, generateVoxelSceneDirect, IMAGE_SYSTEM_PROMPT, VOXEL_PROMPT } from './services/gemini';
import { extractHtmlFromText, hideBodyText, zoomCamera, injectExporter } from './utils/html';
import { Copy, Sparkles, Wand2, Download, Image as ImageIcon, FileText, Box, Check, HelpCircle, Undo2, Redo2, Share2, ExternalLink } from 'lucide-react';

type AppStatus = 'idle' | 'generating_image' | 'generating_voxels' | 'error';

// Available aspect ratios
const ASPECT_RATIOS = ["1:1", "3:4", "4:3", "16:9", "9:16"];

// Available voxel styles
const VOXEL_STYLES = ['Smooth/Organic', 'Sharp/Blocky', 'Low-Poly'];

// Available voxel material finishes
const MATERIAL_FINISHES = ['Matte', 'Glossy', 'Metallic'];

// Available voxel resolutions
const VOXEL_RESOLUTIONS = [
  'Small 32x32',
  'Medium 64x64',
  'Large 128x128',
  'Avatar / Profile Picture (1:1)',
  'Facebook Cover Banner (Wide)',
  'Social Media Banner (16:9)'
];

// Allowed file types
const ALLOWED_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/heic',
  'image/heif'
];

const SAMPLE_PROMPTS = [
    "A tree house under the sea",
    "A cyberpunk street food stall", 
    "An ancient temple floating in the sky",
    "A cozy winter cabin with smoke",
    "A futuristic mars rover",
    "A dragon guarding gold"
];

interface Example {
  img: string;
  html: string;
}

const EXAMPLES: Example[] = [
  { img: 'https://www.gstatic.com/aistudio/starter-apps/image_to_voxel/example1.png', html: '/examples/example1.html' },
  { img: 'https://www.gstatic.com/aistudio/starter-apps/image_to_voxel/example2.png', html: '/examples/example2.html' },
  { img: 'https://www.gstatic.com/aistudio/starter-apps/image_to_voxel/example3.png', html: '/examples/example3.html' },
];

const App: React.FC = () => {
  const [prompt, setPrompt] = useState('');
  const [placeholderIndex, setPlaceholderIndex] = useState(0);
  
  // Main View State
  const [imageData, setImageData] = useState<string | null>(null);
  const [voxelCode, setVoxelCode] = useState<string | null>(null);
  
  // User Content Persistence (Stores the user's work separately from examples)
  const [userContent, setUserContent] = useState<{
      image: string;
      voxel: string | null;
      prompt: string;
  } | null>(null);

  // Navigation State
  const [selectedTile, setSelectedTile] = useState<number | 'user' | null>(null);
  const [showGenerator, setShowGenerator] = useState(false);

  const [status, setStatus] = useState<AppStatus>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const [useOptimization, setUseOptimization] = useState(true);
  const [aspectRatio, setAspectRatio] = useState('1:1');
  const [voxelStyle, setVoxelStyle] = useState('Smooth/Organic');
  const [voxelResolution, setVoxelResolution] = useState('Medium 64x64');
  const [voxelBgColor, setVoxelBgColor] = useState('#0a0a0a');
  const [voxelMaterial, setVoxelMaterial] = useState('Matte');
  const [voxelAutoRotate, setVoxelAutoRotate] = useState(true);
  const [viewMode, setViewMode] = useState<'image' | 'voxel'>('image');

  // Interface for keeping track of historical generator configurations
  interface GeneratorSettings {
    aspectRatio: string;
    voxelStyle: string;
    voxelResolution: string;
    voxelBgColor: string;
    voxelMaterial: string;
    voxelAutoRotate: boolean;
  }

  // Undo/Redo tracking stacks
  const [history, setHistory] = useState<GeneratorSettings[]>([]);
  const [future, setFuture] = useState<GeneratorSettings[]>([]);

  // Capture current state of option inputs in history before a change occurs
  const saveHistoryState = () => {
    const currentSnapshot: GeneratorSettings = {
        aspectRatio,
        voxelStyle,
        voxelResolution,
        voxelBgColor,
        voxelMaterial,
        voxelAutoRotate,
    };
    setHistory(prev => [...prev, currentSnapshot]);
    setFuture([]); // Clear future redo options on any manual action
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    const currentSnapshot: GeneratorSettings = {
        aspectRatio,
        voxelStyle,
        voxelResolution,
        voxelBgColor,
        voxelMaterial,
        voxelAutoRotate,
    };
    const prev = history[history.length - 1];
    setHistory(history.slice(0, -1));
    setFuture(f => [currentSnapshot, ...f]);

    // Revert settings states
    setAspectRatio(prev.aspectRatio);
    setVoxelStyle(prev.voxelStyle);
    setVoxelResolution(prev.voxelResolution);
    setVoxelBgColor(prev.voxelBgColor);
    setVoxelMaterial(prev.voxelMaterial);
    setVoxelAutoRotate(prev.voxelAutoRotate);
  };

  const handleRedo = () => {
    if (future.length === 0) return;
    const currentSnapshot: GeneratorSettings = {
        aspectRatio,
        voxelStyle,
        voxelResolution,
        voxelBgColor,
        voxelMaterial,
        voxelAutoRotate,
    };
    const next = future[0];
    setFuture(future.slice(1));
    setHistory(h => [...h, currentSnapshot]);

    // Advance settings states
    setAspectRatio(next.aspectRatio);
    setVoxelStyle(next.voxelStyle);
    setVoxelResolution(next.voxelResolution);
    setVoxelBgColor(next.voxelBgColor);
    setVoxelMaterial(next.voxelMaterial);
    setVoxelAutoRotate(next.voxelAutoRotate);
  };
  
  // Streaming Thoughts State
  const [thinkingText, setThinkingText] = useState<string | null>(null);
  
  const [loadedThumbnails, setLoadedThumbnails] = useState<Record<string, string>>({});

  // Quick Copy State
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');

  // Export Scene State
  const [exportStatus, setExportStatus] = useState<'idle' | 'exporting' | 'success' | 'error'>('idle');
  const [exportFormat, setExportFormat] = useState<'gltf' | 'obj' | 'jpg' | 'pdf' | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  // New UI States
  const [isDragging, setIsDragging] = useState(false);
  const [isViewerVisible, setIsViewerVisible] = useState(true);
  const [isEnhancing, setIsEnhancing] = useState(false);

  // Social Sharing States
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [shareMessage, setShareMessage] = useState('');
  const [copiedShareLink, setCopiedShareLink] = useState(false);

  // Parse query parameters on application startup to load prefilled prompts/styles
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const urlPrompt = params.get('prompt');
      if (urlPrompt) {
        setPrompt(decodeURIComponent(urlPrompt));
      }
      const urlStyle = params.get('style');
      if (urlStyle && VOXEL_STYLES.includes(urlStyle)) {
        setVoxelStyle(urlStyle);
      }
      const urlMaterial = params.get('material');
      if (urlMaterial && MATERIAL_FINISHES.includes(urlMaterial)) {
        setVoxelMaterial(urlMaterial);
      }
      const urlResolution = params.get('resolution');
      if (urlResolution && VOXEL_RESOLUTIONS.includes(urlResolution)) {
        setVoxelResolution(urlResolution);
      }
    } catch (e) {
      console.error("Error reading initial query parameters:", e);
    }
  }, []);

  // Construct sharing parameters
  const getShareUrl = () => {
    try {
      const baseObj = window.location.origin + window.location.pathname;
      const params = new URLSearchParams();
      if (prompt) params.set('prompt', prompt);
      if (voxelStyle) params.set('style', voxelStyle);
      if (voxelMaterial) params.set('material', voxelMaterial);
      if (voxelResolution) params.set('resolution', voxelResolution);
      
      const paramStr = params.toString();
      return paramStr ? `${baseObj}?${paramStr}` : baseObj;
    } catch {
      return 'https://ai.studio/build';
    }
  };

  const handleOpenShare = () => {
    const defaultMsg = `Check out this amazing 3D Voxel scene representing "${prompt || 'my custom creation'}" generated with Gemini AI! Style: "${voxelStyle}", Material: "${voxelMaterial}". #VoxelArt #ThreeJS #AIArt`;
    setShareMessage(defaultMsg);
    setCopiedShareLink(false);
    setIsShareModalOpen(true);
  };

  const handleCopyShareUrl = async () => {
    const url = getShareUrl();
    try {
      await navigator.clipboard.writeText(url);
      setCopiedShareLink(true);
      setTimeout(() => setCopiedShareLink(false), 2000);
    } catch {
      try {
        const textArea = document.createElement("textarea");
        textArea.value = url;
        textArea.style.position = "fixed";
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        document.execCommand('copy');
        document.body.removeChild(textArea);
        setCopiedShareLink(true);
        setTimeout(() => setCopiedShareLink(false), 2000);
      } catch (err) {
        console.error("Failed to copy link:", err);
      }
    }
  };

  const getXShareLink = () => {
    return `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareMessage)}&url=${encodeURIComponent(getShareUrl())}`;
  };

  const getFacebookShareLink = () => {
    return `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(getShareUrl())}`;
  };

  const getLinkedInShareLink = () => {
    return `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(getShareUrl())}`;
  };

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Rotate placeholders
  useEffect(() => {
    const interval = setInterval(() => {
        setPlaceholderIndex((prev) => (prev + 1) % SAMPLE_PROMPTS.length);
    }, 3000);
    return () => clearInterval(interval);
  }, []);

  // Set up full-featured export listeners from inside iframe
  useEffect(() => {
    const handleIframeMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === 'EXPORT_SUCCESS') {
        setExportStatus('success');
        setTimeout(() => setExportStatus('idle'), 2500);
      } else if (event.data && event.data.type === 'EXPORT_ERROR') {
        setExportStatus('error');
        setErrorMsg(event.data.message || "Failed to export the 3D scene.");
        setTimeout(() => setExportStatus('idle'), 3000);
      }
    };

    window.addEventListener('message', handleIframeMessage);
    return () => {
      window.removeEventListener('message', handleIframeMessage);
    };
  }, []);

  const handleExportScene = (format: 'gltf' | 'obj' | 'jpg' | 'pdf') => {
    if (!iframeRef.current || !iframeRef.current.contentWindow) {
      setErrorMsg("The 3D scene viewer is not fully loaded. Please wait a moment and try again.");
      return;
    }
    setExportStatus('exporting');
    setExportFormat(format);
    const filename = prompt ? prompt.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') : 'voxel-scene';
    iframeRef.current.contentWindow.postMessage({
      type: 'EXPORT_SCENE',
      format,
      filename: filename || 'voxel-scene'
    }, '*');
  };

  // Load thumbnails via fetch to bypass potential img tag static serving issues
  useEffect(() => {
    const createdUrls: string[] = [];
    const loadThumbnails = async () => {
      const loaded: Record<string, string> = {};
      await Promise.all(EXAMPLES.map(async (ex) => {
        try {
          const response = await fetch(ex.img);
          if (response.ok) {
            const blob = await response.blob();
            const url = URL.createObjectURL(blob);
            createdUrls.push(url);
            loaded[ex.img] = url;
          }
        } catch (e) {
          console.error("Failed to load thumbnail:", ex.img, e);
        }
      }));
      setLoadedThumbnails(loaded);
    };
    loadThumbnails();

    return () => {
        // Cleanup object URLs to avoid memory leaks
        createdUrls.forEach(url => URL.revokeObjectURL(url));
    };
  }, []);

  const handleError = (err: any) => {
    setStatus('error');
    setErrorMsg(err.message || 'An unexpected error occurred.');
    console.error(err);
  };

  const handleImageGenerate = async () => {
    if (!prompt.trim()) return;
    
    // Ensure we are effectively on the user tile logic
    setStatus('generating_image');
    setErrorMsg('');
    setImageData(null);
    setVoxelCode(null);
    setThinkingText(null);
    setViewMode('image');
    
    // Reveal viewer when generation starts
    setIsViewerVisible(true);

    try {
      // Pass the optimization flag directly to the generation service
      const imageUrl = await generateImage(prompt, aspectRatio, useOptimization);
      
      // Update User Content
      const newUserContent = {
          image: imageUrl,
          voxel: null,
          prompt: prompt
      };
      setUserContent(newUserContent);
      
      // Update View
      setImageData(imageUrl);
      setVoxelCode(null);
      setSelectedTile('user');
      
      setStatus('idle');
      setShowGenerator(false); // Close generator on success
    } catch (err) {
      handleError(err);
    }
  };

  const handlePromptEnhance = async () => {
    if (!prompt.trim()) return;
    setIsEnhancing(true);
    setErrorMsg('');
    try {
      const enhanced = await enhancePrompt(prompt);
      setPrompt(enhanced);
    } catch (err) {
      console.error("Enhancement failed:", err);
      setErrorMsg("Failed to enhance prompt. Please try again.");
    } finally {
      setIsEnhancing(false);
    }
  };

  const handleDirectVoxelGenerate = async () => {
    if (!prompt.trim()) return;

    setStatus('generating_voxels');
    setErrorMsg('');
    setImageData(null);
    setVoxelCode(null);
    setThinkingText(null);
    setViewMode('voxel'); // Instantly focus on the 3D voxel tab!
    setIsViewerVisible(true);

    let thoughtBuffer = "";

    try {
      // Parallelize image representation and direct 3D scene creation so we populate both tabs instantly!
      const voxelPromise = generateVoxelSceneDirect(prompt, voxelStyle, voxelResolution, voxelBgColor, voxelMaterial, voxelAutoRotate, (thoughtFragment) => {
        thoughtBuffer += thoughtFragment;
        const matches = thoughtBuffer.match(/\*\*([^*]+)\*\*/g);
        if (matches && matches.length > 0) {
          const lastMatch = matches[matches.length - 1];
          const header = lastMatch.replace(/\*\*/g, '').trim();
          setThinkingText(prev => prev === header ? prev : header);
        }
      });

      const imagePromise = generateImage(`Voxel art representation of: ${prompt}`, aspectRatio, useOptimization)
        .catch(err => {
          console.warn("Parallel image generation failed:", err);
          return null;
        });

      const [directVoxelRaw, generatedImageBase64] = await Promise.all([voxelPromise, imagePromise]);

      const cleanedVoxelCode = injectExporter(zoomCamera(hideBodyText(directVoxelRaw)));
      setVoxelCode(cleanedVoxelCode);

      if (generatedImageBase64) {
        setImageData(generatedImageBase64);
        setUserContent({
          image: generatedImageBase64,
          voxel: cleanedVoxelCode,
          prompt: prompt
        });
      } else {
        setImageData("https://www.gstatic.com/aistudio/starter-apps/image_to_voxel/example1.png");
      }

      setSelectedTile('user');
      setStatus('idle');
      setThinkingText(null);
      setShowGenerator(false); // Close generator view on success
    } catch (err) {
      handleError(err);
    }
  };

  const processFile = (file: File) => {
    if (!ALLOWED_MIME_TYPES.includes(file.type)) {
      handleError(new Error("Invalid file type. Please upload PNG, JPEG, WEBP, HEIC, or HEIF."));
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const result = e.target?.result as string;
      
      // Update User Content
      const newUserContent = {
          image: result,
          voxel: null,
          prompt: ''
      };
      setUserContent(newUserContent);

      // Update View
      setImageData(result);
      setVoxelCode(null);
      setViewMode('image');
      setStatus('idle');
      setErrorMsg('');
      setSelectedTile('user');
      setShowGenerator(false);
      
      // Reveal viewer on upload
      setIsViewerVisible(true);
    };
    reader.onerror = () => handleError(new Error("Failed to read file"));
    reader.readAsDataURL(file);
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) processFile(file);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
        processFile(file);
    }
  };

  const handleExampleClick = async (example: Example, index: number) => {
    if (status !== 'idle' && status !== 'error') return;
    
    setSelectedTile(index);
    setShowGenerator(false);
    setErrorMsg('');
    setThinkingText(null);
    setIsViewerVisible(true);
    
    try {
      // 1. Fetch Image
      const imgResponse = await fetch(example.img);
      if (!imgResponse.ok) throw new Error(`Failed to load example image: ${imgResponse.statusText}`);
      const imgBlob = await imgResponse.blob();
      
      const base64Img = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => resolve(e.target?.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(imgBlob);
      });

      // 2. Fetch HTML
      let htmlText = '';
      try {
        const htmlResponse = await fetch(example.html);
        if (htmlResponse.ok) {
            const rawText = await htmlResponse.text();
            // Extract, clean, and zoom
            htmlText = injectExporter(zoomCamera(hideBodyText(extractHtmlFromText(rawText))));
        } else {
            console.warn("HTML file not found, using placeholder");
            htmlText = `<html><body><p>${example.html} not found.</p></body></html>`;
        }
      } catch (e) {
          console.warn("Failed to fetch HTML", e);
          htmlText = "<html><body>Error loading example scene.</body></html>";
      }

      setImageData(base64Img);
      setVoxelCode(htmlText);
      setViewMode('voxel'); // Switch directly to voxel view for examples
      setStatus('idle');

    } catch (err) {
      handleError(err);
    }
  };

  const handleUserTileClick = () => {
      if (status !== 'idle' && status !== 'error') return;

      if (selectedTile === 'user') {
          // Already selected? Toggle generator to allow editing/regenerating
          const willShow = !showGenerator;
          setShowGenerator(willShow);
          
          if (willShow) {
            // If opening generator, hide viewer until action taken
            setIsViewerVisible(false);
          } else {
            // If closing generator, if we have content, show it. 
            // If no content, show placeholder (and deselect tile to reset state).
            setIsViewerVisible(true);
            
            if (!userContent) {
              setSelectedTile(null);
            }
          }
      } else {
          // Switch to user content or initialize it
          setSelectedTile('user');
          setShowGenerator(true); 
          
          // Hide viewer when initializing create mode
          setIsViewerVisible(false);

          if (userContent) {
              setImageData(userContent.image);
              setVoxelCode(userContent.voxel);
              setPrompt(userContent.prompt); // Restore prompt
              setViewMode(userContent.voxel ? 'voxel' : 'image');
          } else {
              // If no content yet, clear the view to show default placeholder
              setImageData(null);
              setVoxelCode(null);
              setViewMode('image');
          }
      }
  };

  const handleVoxelize = async () => {
    if (!imageData) return;
    setStatus('generating_voxels');
    setErrorMsg('');
    setThinkingText(null);
    // Ensure visible during processing
    setIsViewerVisible(true);
    
    let thoughtBuffer = "";

    try {
      const codeRaw = await generateVoxelScene(imageData, voxelStyle, voxelResolution, voxelBgColor, voxelMaterial, voxelAutoRotate, (thoughtFragment) => {
          thoughtBuffer += thoughtFragment;
          
          const matches = thoughtBuffer.match(/\*\*([^*]+)\*\*/g);
          
          if (matches && matches.length > 0) {
              const lastMatch = matches[matches.length - 1];
              const header = lastMatch.replace(/\*\*/g, '').trim();
              setThinkingText(prev => prev === header ? prev : header);
          }
      });
      
      // Clean and Zoom
      const code = injectExporter(zoomCamera(hideBodyText(codeRaw)));
      setVoxelCode(code);
      
      // Update persisted user content if we are working on the user tile
      if (selectedTile === 'user') {
          setUserContent(prev => prev ? ({...prev, voxel: code}) : null);
      }
      
      setViewMode('voxel');
      setStatus('idle');
      setThinkingText(null);
    } catch (err) {
      handleError(err);
    }
  };

  const handleQuickCopy = async () => {
    if (!voxelCode) return;
    try {
      // Decode with full multi-byte support safely, and generate base64 Data URL
      const bytes = new TextEncoder().encode(voxelCode);
      const binString = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
      const base64Html = btoa(binString);
      const directSourceUrl = `data:text/html;base64,${base64Html}`;

      await navigator.clipboard.writeText(directSourceUrl);
      setCopyStatus('copied');
      setTimeout(() => setCopyStatus('idle'), 2000);
    } catch (err) {
      console.error("Failed to copy source URL using clipboard API:", err);
      // Fallback
      try {
        const bytes = new TextEncoder().encode(voxelCode);
        const binString = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
        const base64Html = btoa(binString);
        const directSourceUrl = `data:text/html;base64,${base64Html}`;

        const textArea = document.createElement("textarea");
        textArea.value = directSourceUrl;
        textArea.style.position = "fixed";
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        document.execCommand('copy');
        document.body.removeChild(textArea);
        setCopyStatus('copied');
        setTimeout(() => setCopyStatus('idle'), 2000);
      } catch (fallbackErr) {
        setCopyStatus('error');
        setTimeout(() => setCopyStatus('idle'), 2000);
      }
    }
  };

  const handleDownload = () => {
    if (viewMode === 'image' && imageData) {
      const a = document.createElement('a');
      a.href = imageData;
      const ext = imageData.includes('image/jpeg') ? 'jpg' : 'png';
      a.download = `voxelize-image-${Date.now()}.${ext}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } else if (viewMode === 'voxel' && voxelCode) {
      const a = document.createElement('a');
      a.href = `data:text/html;charset=utf-8,${encodeURIComponent(voxelCode)}`;
      a.download = `voxel-scene-${Date.now()}.html`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  };

  const isLoading = status !== 'idle' && status !== 'error';

  // Construct the display prompt for loading screen
  const getDisplayPrompt = () => {
    if (status === 'generating_image') {
      return useOptimization ? `${IMAGE_SYSTEM_PROMPT}\n\nSubject: ${prompt}` : prompt;
    }
    if (status === 'generating_voxels') {
      let promptText = VOXEL_PROMPT;

      const stylePromptMap: Record<string, string> = {
        'Smooth/Organic': " Make the voxel scene specifically in a 'Smooth/Organic' style. Optimize three.js geometry and material configurations to create smooth curved shapes, organic rounded structures, and soft color gradients/intersections.",
        'Sharp/Blocky': " Make the voxel scene specifically in a 'Sharp/Blocky' style. Use classic rigid, sharp edge-aligned cube geometries with distinct boundaries, perfect alignment to an integer coordinates grid (x, y, z), and clean blocky layouts.",
        'Low-Poly': " Make the voxel scene specifically in a 'Low-Poly' style. Design with angular, low-polygon mesh structures, flat-shaded surfaces, distinct geometric facet groups, and minimal vertex/triangle counts."
      };
      promptText += stylePromptMap[voxelStyle] || ` Make the voxel scene in a '${voxelStyle}' style.`;

      const resPromptMap: Record<string, string> = {
        'Small 32x32': " Utilize a lightweight, low-density grid layout mimicking a classic 32x32x32 retro pixel art feeling, keeping individual voxel cubes relatively prominent.",
        'Medium 64x64': " Use a medium-density 64x64x64 grid layout to represent the scene with standard balanced voxel detail.",
        'Large 128x128': " Construct a highly detailed, high-density 128x128x128 voxel grid structure allowing for rich textures and smaller voxel increments.",
        'Avatar / Profile Picture (1:1)': " Sized and framed specifically to fit an elegant social media avatar or circular profile icon. Align subject centrally in a 1:1 camera frame with clean margins.",
        'Facebook Cover Banner (Wide)': " Sized and formatted precisely for a Facebook cover banner. Use a panoramic landscape layout with wide horizontal spacing.",
        'Social Media Banner (16:9)': " Use a 16:9 panoramic widescreen background layout beautifully suited for social media template headers."
      };
      promptText += resPromptMap[voxelResolution] || ` Set the voxel density and layout framing to suit '${voxelResolution}' size and grid configuration.`;

      // Custom Background Color
      promptText += ` Set the custom background color of the Three.js scene (renderer clearColor, body css background, scene.background, etc.) to the hex color ${voxelBgColor} precisely. Make sure all light sources, fog (if any), and shadow/contrast settings are balanced nicely with this chosen background color. Ensure objects remain perfectly visible against it.`;

      return promptText;
    }
    return '';
  };

  return (
    <div className="min-h-screen flex flex-col items-center py-12 px-4 sm:px-6 lg:px-8 font-sans bg-white">
      <style>
        {`
          .loading-dots::after {
            content: '';
            animation: dots 2s steps(4, end) infinite;
          }
          @keyframes dots {
            0%, 20% { content: ''; }
            40% { content: '.'; }
            60% { content: '..'; }
            80% { content: '...'; }
          }
          div#root:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > h1:nth-of-type(1) {
            border-style: inset !important;
            border-width: 5.4px !important;
            border-radius: -7px !important;
            border-color: #060606 !important;
            font-family: monospace !important;
            font-style: normal !important;
            text-decoration-line: none !important;
            width: 503px !important;
            background-color: #f4f4fc !important;
          }
          div#root:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > div:nth-of-type(1) > p:nth-of-type(1) {
            border-width: 5px !important;
            border-style: inset !important;
            border-color: #000001 !important;
            font-family: monospace !important;
            width: 503px !important;
          }
        `}
      </style>
      <div className="w-full max-w-2xl space-y-8">
        
        {/* Header */}
        <div className="text-center border-b-2 border-black pb-6">
          <h1 className="text-4xl sm:text-5xl font-black leading-[0.9] tracking-tight">IMAGE TO VOXEL ART</h1>
          <p className="mt-2 text-lg text-gray-600 font-semibold">Create voxel art scenes inspired by any image, with Gemini 3.</p>
        </div>

        {/* Example Tiles & User Tile */}
        <div className="grid grid-cols-4 gap-4 w-full">
            {EXAMPLES.map((ex, idx) => (
                <button
                    key={idx}
                    type="button"
                    onClick={() => handleExampleClick(ex, idx)}
                    disabled={isLoading}
                    aria-label={`Load Example ${idx + 1}`}
                    className={`aspect-square relative overflow-hidden group focus:outline-none disabled:opacity-50 cursor-pointer bg-gray-100 transition-all duration-200
                        border-2 border-black
                        active:translate-y-0 active:shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] active:scale-100
                        ${selectedTile === idx 
                            ? 'scale-[1.02] shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] -translate-y-1' 
                            : 'hover:border-gray-600 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] hover:-translate-y-1 hover:shadow-[6px_6px_0px_0px_rgba(0,0,0,1)]'}
                    `}
                    title="Click to view example scene"
                >
                     {loadedThumbnails[ex.img] ? (
                        <img 
                            src={loadedThumbnails[ex.img]} 
                            alt={`Example ${idx + 1}`} 
                            className="w-full h-full object-cover"
                        />
                     ) : (
                        <div className="w-full h-full flex items-center justify-center bg-gray-200 text-gray-400 text-xs uppercase font-bold animate-pulse">
                            Loading...
                        </div>
                     )}
                     {selectedTile !== idx && <div className="absolute inset-0 bg-white bg-opacity-40 group-hover:bg-opacity-0 transition-all duration-200"></div>}
                </button>
            ))}
            
             {/* User Generate / Generated Tile */}
             <button
                type="button"
                onClick={handleUserTileClick}
                disabled={isLoading}
                aria-label="Generate new scene"
                className={`aspect-square flex flex-col items-center justify-center transition-all duration-200 focus:outline-none disabled:opacity-50 group overflow-hidden relative border-2 border-black
                    active:translate-y-0 active:shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] active:scale-100
                    ${selectedTile === 'user' ? 'scale-[1.02] -translate-y-1' : 'hover:border-gray-600 hover:-translate-y-1 hover:shadow-[6px_6px_0px_0px_rgba(0,0,0,1)]'}
                    ${!userContent && !showGenerator ? 'bg-white text-black hover:bg-gray-50 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]' : 'bg-white'}
                    ${showGenerator && selectedTile === 'user' 
                        ? 'bg-black text-white shadow-[4px_4px_0px_0px_#888]' 
                        : (selectedTile === 'user' ? 'shadow-[6px_6px_0px_0px_rgba(0,0,0,1)]' : 'shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]')}
                `}
                title={userContent ? "View Generated Image" : "Generate New Image"}
             >
                 {userContent ? (
                     <>
                        <img src={userContent.image} alt="My Generation" className="w-full h-full object-cover" />
                        
                        {/* Overlay when deselected */}
                        {selectedTile !== 'user' && (
                             <div className="absolute inset-0 bg-black bg-opacity-30 flex items-center justify-center group-hover:bg-opacity-50 transition-all">
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor" className="w-12 h-12 text-white drop-shadow-md">
                                    <path strokeLinecap="square" strokeLinejoin="miter" d="M12 4.5v15m7.5-7.5h-15" />
                                </svg>
                             </div>
                        )}

                        {/* Overlay when editing */}
                        {selectedTile === 'user' && showGenerator && (
                            <div className="absolute inset-0 bg-black bg-opacity-50 flex items-center justify-center">
                                <span className="text-white font-bold uppercase text-sm">Editing</span>
                            </div>
                        )}
                     </>
                 ) : (
                    <>
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className={`w-10 h-10 transition-transform duration-300 ${showGenerator ? 'rotate-45' : 'group-hover:scale-110'}`}>
                            <path strokeLinecap="square" strokeLinejoin="miter" d="M12 4.5v15m7.5-7.5h-15" />
                        </svg>
                        <span className="text-xs font-bold uppercase mt-2">{showGenerator ? 'Close' : 'Generate'}</span>
                    </>
                 )}
             </button>
        </div>

        {/* Generator Input Section (Collapsible) */}
        {showGenerator && (
            <div className="space-y-6 animate-in slide-in-from-top-4 fade-in duration-300 border-2 border-black p-6 bg-gray-50 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] relative z-10">
            
            {/* Upload Section */}
            <div className="w-full">
                <label className="block text-sm font-bold mb-2 uppercase">
                    Upload Image
                </label>
                <div 
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                    onClick={() => fileInputRef.current?.click()}
                    className={`
                        w-full h-64 border-2 border-dashed border-black flex flex-col items-center justify-center cursor-pointer transition-colors
                        ${isDragging ? 'bg-gray-200' : 'bg-white hover:bg-gray-50'}
                    `}
                >
                    <input
                        type="file"
                        accept={ALLOWED_MIME_TYPES.join(',')}
                        ref={fileInputRef}
                        onChange={handleFileUpload}
                        className="hidden"
                    />
                    <p className="font-bold uppercase text-sm text-gray-600">Drag and drop or click to upload image</p>
                </div>
            </div>
            
            <div className="relative flex items-center justify-center w-full">
                 <div className="border-t-2 border-gray-200 w-full absolute"></div>
                 <span className="bg-gray-50 px-3 text-xs font-bold text-gray-400 uppercase relative z-10">OR</span>
            </div>

            <div className="flex flex-col gap-4">
                <div className="w-full">
                    <div className="flex justify-between items-center mb-2">
                        <label htmlFor="prompt" className="block text-sm font-bold uppercase transition-all">
                            Generate with Gemini AI
                        </label>
                        <button
                            type="button"
                            onClick={handlePromptEnhance}
                            disabled={isLoading || isEnhancing || !prompt.trim()}
                            className="text-xs font-bold uppercase px-3 py-1.5 bg-black text-white hover:bg-gray-800 disabled:opacity-50 transition-all flex items-center gap-1.5 border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:-translate-y-0.5 active:translate-y-0 active:shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] cursor-pointer select-none"
                            title="Supercharge your simple prompt with high-intelligence AI description details"
                        >
                            <Sparkles className={`w-3.5 h-3.5 text-yellow-400 ${isEnhancing ? 'animate-spin' : ''}`} />
                            {isEnhancing ? 'Enhancing...' : 'AI Smart Enhancer'}
                        </button>
                    </div>
                    <input
                        id="prompt"
                        type="text"
                        value={prompt}
                        onChange={(e) => setPrompt(e.target.value)}
                        placeholder={SAMPLE_PROMPTS[placeholderIndex]}
                        aria-label="Image prompt description"
                        className="w-full px-3 border-2 border-black focus:outline-none focus:ring-0 rounded-none text-lg placeholder-gray-400 bg-white h-12"
                        disabled={isLoading}
                    />
                </div>
                
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 mb-1 border-b border-black pb-2">
                    <span className="text-xs font-mono font-bold uppercase text-gray-500">Geometry, Style & Rendering Options</span>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={handleUndo}
                            disabled={history.length === 0}
                            className="px-2.5 py-1 text-[11px] font-bold uppercase border-2 border-black bg-white hover:bg-gray-100 disabled:opacity-40 disabled:hover:bg-white text-black flex items-center gap-1 transition-all shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] hover:-translate-y-0.5 hover:shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] active:translate-y-0 active:shadow-none select-none cursor-pointer"
                            title="Undo last setting adjustment"
                        >
                            <Undo2 className="w-3.5 h-3.5" />
                            <span>Undo ({history.length})</span>
                        </button>
                        <button
                            type="button"
                            onClick={handleRedo}
                            disabled={future.length === 0}
                            className="px-2.5 py-1 text-[11px] font-bold uppercase border-2 border-black bg-white hover:bg-gray-100 disabled:opacity-40 disabled:hover:bg-white text-black flex items-center gap-1 transition-all shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] hover:-translate-y-0.5 hover:shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] active:translate-y-0 active:shadow-none select-none cursor-pointer"
                            title="Redo next setting adjustment"
                        >
                            <Redo2 className="w-3.5 h-3.5" />
                            <span>Redo ({future.length})</span>
                        </button>
                    </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                    <div>
                        <label htmlFor="aspect" className="block text-sm font-bold mb-2 uppercase">
                            Aspect Ratio
                        </label>
                        <select
                            id="aspect"
                            value={aspectRatio}
                            onChange={(e) => {
                                saveHistoryState();
                                setAspectRatio(e.target.value);
                            }}
                            disabled={isLoading}
                            aria-label="Select aspect ratio"
                            className="w-full px-3 border-2 border-black focus:outline-none rounded-none bg-white h-12 text-sm font-bold uppercase cursor-pointer"
                        >
                            {ASPECT_RATIOS.map(ratio => (
                                <option key={ratio} value={ratio}>{ratio}</option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="voxel-style" className="block text-sm font-bold mb-2 uppercase">
                            Voxel Style
                        </label>
                        <select
                            id="voxel-style"
                            value={voxelStyle}
                            onChange={(e) => {
                                saveHistoryState();
                                setVoxelStyle(e.target.value);
                            }}
                            disabled={isLoading}
                            aria-label="Select voxel style"
                            className="w-full px-3 border-2 border-black focus:outline-none rounded-none bg-white h-12 text-sm font-bold uppercase cursor-pointer"
                        >
                            {VOXEL_STYLES.map(style => (
                                <option key={style} value={style}>{style}</option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="voxel-material" className="block text-sm font-bold mb-2 uppercase">
                            Material Finish
                        </label>
                        <select
                            id="voxel-material"
                            value={voxelMaterial}
                            onChange={(e) => {
                                saveHistoryState();
                                setVoxelMaterial(e.target.value);
                            }}
                            disabled={isLoading}
                            aria-label="Select material finish"
                            className="w-full px-3 border-2 border-black focus:outline-none rounded-none bg-white h-12 text-sm font-bold uppercase cursor-pointer"
                        >
                            {MATERIAL_FINISHES.map(finish => (
                                <option key={finish} value={finish}>{finish}</option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="voxel-resolution" className="block text-sm font-bold mb-2 uppercase">
                            Voxel Resolution
                        </label>
                        <select
                            id="voxel-resolution"
                            value={voxelResolution}
                            onChange={(e) => {
                                saveHistoryState();
                                setVoxelResolution(e.target.value);
                            }}
                            disabled={isLoading}
                            aria-label="Select voxel resolution"
                            className="w-full px-3 border-2 border-black focus:outline-none rounded-none bg-white h-12 text-sm font-bold uppercase cursor-pointer"
                        >
                            {VOXEL_RESOLUTIONS.map(res => (
                                <option key={res} value={res}>{res}</option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="bg-color-picker" className="block text-sm font-bold mb-2 uppercase">
                            Voxel BG Color
                        </label>
                        <div className="flex h-12 border-2 border-black bg-white overflow-hidden">
                            <input
                                id="bg-color-picker"
                                type="color"
                                value={voxelBgColor}
                                onMouseDown={saveHistoryState}
                                onChange={(e) => setVoxelBgColor(e.target.value)}
                                disabled={isLoading}
                                className="w-12 h-full border-r-2 border-black cursor-pointer p-0 bg-transparent flex-shrink-0"
                            />
                            <input
                                id="bg-color-text"
                                type="text"
                                value={voxelBgColor}
                                onFocus={saveHistoryState}
                                onChange={(e) => {
                                    if (e.target.value.startsWith('#') || e.target.value.length <= 7) {
                                        setVoxelBgColor(e.target.value);
                                    }
                                }}
                                disabled={isLoading}
                                placeholder="#0a0a0a"
                                className="w-full px-3 h-full focus:outline-none uppercase font-mono text-xs font-bold"
                            />
                        </div>
                    </div>
                </div>
            </div>

            <div className="flex flex-col sm:flex-row justify-end items-center gap-6 mt-2">
                <label 
                    className="flex items-center cursor-pointer select-none"
                    title="Enable/disable auto-rotation on the Three.js scene"
                >
                    <div className="relative">
                    <input
                        type="checkbox"
                        className="sr-only"
                        checked={voxelAutoRotate}
                        onChange={(e) => {
                            saveHistoryState();
                            setVoxelAutoRotate(e.target.checked);
                        }}
                        disabled={isLoading}
                        aria-label="Toggle auto-rotate"
                    />
                    <div className={`block w-10 h-6 border-2 border-black ${voxelAutoRotate ? 'bg-black' : 'bg-gray-500'}`}></div>
                    <div className={`dot absolute left-1 top-1 bg-white w-4 h-4 transition-transform ${voxelAutoRotate ? 'translate-x-4' : ''}`}></div>
                    </div>
                    <div className="ml-3 text-sm font-bold uppercase z-0 select-none">Auto-Rotate</div>
                </label>

                <label 
                    className="flex items-center cursor-pointer select-none"
                    title={`Add instruction: ${IMAGE_SYSTEM_PROMPT}`}
                >
                    <div className="relative">
                    <input
                        type="checkbox"
                        className="sr-only"
                        checked={useOptimization}
                        onChange={(e) => setUseOptimization(e.target.checked)}
                        disabled={isLoading}
                        aria-label="Toggle scene prompt optimization"
                    />
                    <div className={`block w-10 h-6 border-2 border-black ${useOptimization ? 'bg-black' : 'bg-gray-500'}`}></div>
                    <div className={`dot absolute left-1 top-1 bg-white w-4 h-4 transition-transform ${useOptimization ? 'translate-x-4' : ''}`}></div>
                    </div>
                    <div className="ml-3 text-sm font-bold uppercase z-0 select-none">Optimise Scene</div>
                </label>

                <button
                    type="button"
                    onClick={handleImageGenerate}
                    disabled={isLoading || !prompt.trim()}
                    title="Generate a 2D inspiration image based on your prompt (you can voxelize this later)"
                    aria-label="Generate image"
                    className="w-full sm:w-44 h-12 bg-white text-black border-2 border-black font-bold uppercase hover:bg-gray-100 disabled:opacity-50 transition-all shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] hover:-translate-y-1 hover:shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] active:translate-y-0 active:shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] text-xs whitespace-nowrap cursor-pointer"
                >
                    {status === 'generating_image' ? 'Generating 2D...' : 'Generate Image'}
                </button>

                <button
                    type="button"
                    onClick={handleDirectVoxelGenerate}
                    disabled={isLoading || !prompt.trim()}
                    title="Directly generates the beautiful interactive 3D voxel art scene AND a matching 2D rendering"
                    aria-label="Direct Voxel 3D"
                    className="w-full sm:w-56 h-12 bg-black text-white border-2 border-black font-bold uppercase hover:bg-gray-900 disabled:opacity-50 transition-all shadow-[4px_4px_0px_0px_rgba(0,0,0,0.5)] hover:-translate-y-1 hover:shadow-[6px_6px_0px_0px_rgba(0,0,0,0.5)] active:translate-y-0 active:shadow-[2px_2px_0px_0px_rgba(0,0,0,0.5)] text-xs whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer"
                >
                    <Wand2 className={`w-3.5 h-3.5 text-yellow-300 ${status === 'generating_voxels' ? 'animate-bounce' : ''}`} />
                    {status === 'generating_voxels' ? 'Generating 3D...' : 'Magic Text-to-Voxel 3D'}
                </button>
            </div>
            </div>
        )}

        {/* Error Message */}
        {errorMsg && (
          <div className="p-4 border-2 border-red-500 bg-red-50 text-red-700 text-sm font-bold animate-in fade-in" role="alert">
            ERROR: {errorMsg}
          </div>
        )}

        {/* Viewer & Buttons Wrapper */}
        <div className="space-y-2">
            {/* Viewer Section */}
            {isViewerVisible && (
            <div className="w-full aspect-square border-2 border-black relative bg-gray-50 flex items-center justify-center overflow-hidden shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]" role="region" aria-label="Content Viewer">
            
            {/* Loading Overlay */}
            {isLoading && (
                <div className="absolute inset-0 bg-white z-20 flex flex-col items-start justify-center p-8 sm:p-12 overflow-hidden" aria-live="polite">
                    {/* Model Status */}
                    <div className="w-full max-w-3xl mb-10 text-xl font-bold tracking-tight">
                        {status === 'generating_image' 
                            ? 'Generating three.js scene with Gemini 2.5 Flash Image' 
                            : 'Generating three.js scene with Gemini 3 Pro'}
                    </div>

                    {/* Prompt Display */}
                    <div className="w-full max-w-3xl mb-8 opacity-70 font-mono text-xs sm:text-sm whitespace-pre-wrap break-words leading-relaxed border-l-2 border-gray-300 pl-4 max-h-[40%] overflow-y-auto">
                        {status === 'generating_voxels' && imageData && (
                            <img 
                                src={imageData} 
                                alt="Source" 
                                className="inline-block h-[1.5em] w-auto mr-2 align-middle border border-gray-300" 
                            />
                        )}
                        <span className="align-middle">{getDisplayPrompt()}</span>
                    </div>

                    {/* Thinking Text */}
                    <div className="w-full max-w-3xl opacity-70 font-mono text-xs sm:text-sm whitespace-pre-wrap break-words max-h-[40%] overflow-y-auto">
                        {thinkingText ? (
                            <span>
                                {thinkingText}
                                <span className="loading-dots"></span>
                            </span>
                        ) : (
                            <span className="loading-dots">Thinking</span>
                        )}
                    </div>
                </div>
            )}

            {!imageData && !isLoading && status !== 'error' && (
                <div className="text-gray-400 text-center px-6 pointer-events-none">
                <p className="text-lg">Select an example, or generate your own!</p>
                </div>
            )}

            {imageData && viewMode === 'image' && (
                <img src={imageData} alt="Generated or Uploaded" className="w-full h-full object-contain" />
            )}

            {voxelCode && viewMode === 'voxel' && (
                <div className="relative w-full h-full">
                    <iframe
                    ref={iframeRef}
                    title="Voxel Scene"
                    srcDoc={voxelCode}
                    className="w-full h-full border-0"
                    sandbox="allow-scripts allow-same-origin allow-popups allow-downloads"
                    />
                    <button
                    type="button"
                    id="floating-copy-btn"
                    onClick={handleQuickCopy}
                    title="Copy direct shareable URL of the 3D scene to clipboard"
                    className="absolute top-4 right-4 px-3 py-2 border-2 border-black bg-white hover:bg-gray-100 text-black font-bold uppercase transition-all duration-150 select-none shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:-translate-y-0.5 hover:shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] active:translate-y-0 active:shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] flex items-center justify-center gap-1 text-xs z-10 cursor-pointer pointer-events-auto font-mono"
                    >
                    <Copy className="w-4 h-4" />
                    {copyStatus === 'copied' ? 'Copied URL!' : copyStatus === 'error' ? 'Copy Error!' : 'Quick Copy URL'}
                    </button>
                </div>
            )}
            </div>
            )}

            {/* Action Buttons  */}
            {isViewerVisible && (
            <div className="flex flex-wrap gap-4 pt-4">
            {imageData && voxelCode && (
                <button
                type="button"
                onClick={() => setViewMode(viewMode === 'image' ? 'voxel' : 'image')}
                disabled={isLoading}
                title={viewMode === 'image' ? 'Switch to voxel scene view' : 'Switch to source image view'}
                aria-label={viewMode === 'image' ? 'Switch to voxel view' : 'Switch to image view'}
                className="flex-1 min-w-[140px] py-4 border-2 border-black bg-white font-bold uppercase transition-all duration-200 disabled:opacity-50 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] hover:bg-gray-50 hover:-translate-y-1 hover:shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] active:translate-y-0 active:shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
                >
                {viewMode === 'image' ? 'View Scene' : 'View Image'}
                </button>
            )}

            {((viewMode === 'image' && imageData) || (viewMode === 'voxel' && voxelCode)) && (
                <button
                type="button"
                id="footer-download-btn"
                onClick={handleDownload}
                disabled={isLoading}
                title={viewMode === 'image' ? 'Download the generated image' : 'Download the voxel HTML file'}
                aria-label={viewMode === 'image' ? 'Download image' : 'Download HTML'}
                className="flex-1 min-w-[140px] py-4 border-2 border-black bg-white font-bold uppercase transition-all duration-200 disabled:opacity-50 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] hover:bg-gray-50 hover:-translate-y-1 hover:shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] active:translate-y-0 active:shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
                >
                {viewMode === 'image' ? 'Download Image' : 'Download HTML'}
                </button>
            )}

            {viewMode === 'voxel' && voxelCode && (
                <button
                type="button"
                id="footer-copy-btn"
                onClick={handleQuickCopy}
                disabled={isLoading}
                title="Generate and copy direct shareable URL of the 3D scene to your clipboard"
                aria-label="Copy scene URL"
                className="flex-1 min-w-[140px] py-4 border-2 border-black bg-white text-black font-bold uppercase transition-all duration-200 disabled:opacity-50 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] hover:bg-gray-50 hover:-translate-y-1 hover:shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] active:translate-y-0 active:shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] flex items-center justify-center gap-2"
                >
                <Copy className="w-5 h-5" />
                {copyStatus === 'copied' ? 'Copied Scene Link!' : copyStatus === 'error' ? 'Copy Failed!' : 'Quick Copy URL'}
                </button>
            )}

            {viewMode === 'voxel' && voxelCode && (
                <button
                type="button"
                id="footer-share-btn"
                onClick={handleOpenShare}
                disabled={isLoading}
                title="Share your custom 3D voxel scene on social media platforms"
                aria-label="Share scene on social media"
                className="flex-1 min-w-[140px] py-4 border-2 border-black bg-white text-black font-bold uppercase transition-all duration-200 disabled:opacity-50 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] hover:bg-gray-50 hover:-translate-y-1 hover:shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] active:translate-y-0 active:shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] flex items-center justify-center gap-2"
                >
                <Share2 className="w-5 h-5 text-indigo-600 animate-pulse" />
                <span>Share Social</span>
                </button>
            )}
            
            {imageData && (
                <button
                type="button"
                onClick={handleVoxelize}
                disabled={isLoading}
                title="Generate 3D voxel art from this image using Gemini 3 Pro"
                aria-label="Generate voxel art"
                className="flex-1 min-w-[160px] py-4 bg-black text-white border-2 border-black font-bold uppercase disabled:opacity-50 transition-all duration-200 shadow-[4px_4px_0px_0px_rgba(0,0,0,0.5)] hover:bg-gray-900 hover:-translate-y-1 hover:shadow-[6px_6px_0px_0px_rgba(0,0,0,0.5)] active:translate-y-0 active:shadow-[2px_2px_0px_0px_rgba(0,0,0,0.5)]"
                >
                {voxelCode ? 'Regenerate voxels' : 'Generate voxels'}
                </button>
            )}
            </div>
            )}

            {/* 3D Scene Export Toolbar (Voxel-only) */}
            {isViewerVisible && viewMode === 'voxel' && voxelCode && (
              <div className="border-2 border-black bg-white p-4 text-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] select-none animate-in slide-in-from-bottom duration-150">
                <div className="flex items-center gap-1.5 mb-2.5">
                  <Download className="w-5 h-5 text-indigo-600 animate-bounce" />
                  <span className="font-extrabold uppercase text-sm tracking-wide">Export & Share 3D Scene Assets</span>
                </div>
                <p className="text-[11px] text-gray-600 font-mono mb-3.5 uppercase leading-relaxed">
                  Extract and download your pixel creations instantly into 3D geometries or high-definition visual assets. Compatible with Blender, Unity, and standard drawing platforms.
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <button
                    type="button"
                    onClick={() => handleExportScene('gltf')}
                    disabled={isLoading || exportStatus === 'exporting'}
                    className="py-2.5 px-2 border-2 border-black bg-[#ebf8ff] hover:bg-[#bee3f8] disabled:opacity-50 text-black font-extrabold uppercase text-xs flex flex-col items-center justify-center gap-1 transition-all shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:-translate-y-0.5 hover:shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] active:translate-y-0 active:shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] cursor-pointer"
                    title="Export as industry standard 3D GLTF asset containing grids, meshes, colors, lights"
                  >
                    <Box className="w-4 h-4 text-blue-500" />
                    <span>GLTF 3D</span>
                    <span className="text-[9px] font-mono text-gray-500 lowercase">full package</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleExportScene('obj')}
                    disabled={isLoading || exportStatus === 'exporting'}
                    className="py-2.5 px-2 border-2 border-black bg-[#f2f2f2] hover:bg-[#e2e2e2] disabled:opacity-50 text-black font-extrabold uppercase text-xs flex flex-col items-center justify-center gap-1 transition-all shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:-translate-y-0.5 hover:shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] active:translate-y-0 active:shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] cursor-pointer"
                    title="Export as standard wavefront OBJ polygon meshes for Blender, Maya, Unity, etc."
                  >
                    <FileText className="w-4 h-4 text-gray-600" />
                    <span>OBJ Model</span>
                    <span className="text-[9px] font-mono text-gray-500 lowercase">3d geometry</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleExportScene('jpg')}
                    disabled={isLoading || exportStatus === 'exporting'}
                    className="py-2.5 px-2 border-2 border-black bg-[#fffaf0] hover:bg-[#feebc8] disabled:opacity-50 text-black font-extrabold uppercase text-xs flex flex-col items-center justify-center gap-1 transition-all shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:-translate-y-0.5 hover:shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] active:translate-y-0 active:shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] cursor-pointer"
                    title="Render and download a classic high-quality JPEG snapshot"
                  >
                    <ImageIcon className="w-4 h-4 text-orange-500" />
                    <span>JPEG Picture</span>
                    <span className="text-[9px] font-mono text-gray-500 lowercase">hi-res render</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleExportScene('pdf')}
                    disabled={isLoading || exportStatus === 'exporting'}
                    className="py-2.5 px-2 border-2 border-black bg-[#fff5f5] hover:bg-[#fed7d7] disabled:opacity-50 text-black font-extrabold uppercase text-xs flex flex-col items-center justify-center gap-1 transition-all shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:-translate-y-0.5 hover:shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] active:translate-y-0 active:shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] cursor-pointer"
                    title="Export rendering on high contrast print-ready PDF layout document"
                  >
                    <FileText className="w-4 h-4 text-red-500" />
                    <span>PDF Layout</span>
                    <span className="text-[9px] font-mono text-gray-500 lowercase">vector sheet</span>
                  </button>
                </div>

                <div className="mt-4 pt-4 border-t-2 border-dashed border-black flex flex-col sm:flex-row items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5 self-start sm:self-auto">
                    <Share2 className="w-4 h-4 text-indigo-600" />
                    <span className="font-extrabold uppercase text-[11px] tracking-wide">Share With The Creative Community</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleOpenShare}
                    className="w-full sm:w-auto px-3.5 py-1.5 bg-[#faf8ff] hover:bg-[#eae6ff] text-black border-2 border-black font-extrabold uppercase text-[10px] flex items-center justify-center gap-1.5 transition-all shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:-translate-y-0.5 hover:shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] active:translate-y-0 active:shadow-none cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Share on X / Facebook / LinkedIn</span>
                  </button>
                </div>

                {/* Status/feedback indicator message */}
                {exportStatus !== 'idle' && (
                  <div className="mt-3.5 p-2 font-mono text-xs uppercase font-extrabold flex items-center gap-2 bg-black text-white px-3 border border-black shadow-[1px_1px_0px_0px_rgba(0,0,0,1)]">
                    {exportStatus === 'exporting' && (
                      <>
                        <span className="inline-block w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                        <span>Compiling, patching and packing {exportFormat?.toUpperCase()}...</span>
                      </>
                    )}
                    {exportStatus === 'success' && (
                      <>
                        <Check className="w-4 h-4 text-green-400" />
                        <span>Successfully exported {exportFormat?.toUpperCase()}! Check downloads directory.</span>
                      </>
                    )}
                    {exportStatus === 'error' && (
                      <span className="text-red-400">Failed exporting {exportFormat?.toUpperCase()}. Refresher needed!</span>
                    )}
                  </div>
                )}
              </div>
            )}
        </div>

        {/* Custom Sharing Social Modal Overlay */}
        {isShareModalOpen && (
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-150">
            <div className="w-full max-w-lg border-4 border-black bg-white text-black p-6 relative shadow-[8px_8px_0px_0px_rgba(0,0,0,1)] animate-in zoom-in-95 duration-150">
              
              {/* Header Title */}
              <h3 className="text-lg font-extrabold uppercase mb-2 border-b-2 border-black pb-2 flex items-center gap-2">
                <Share2 className="w-5 h-5 text-indigo-600 animate-bounce" />
                <span>Share Voxel Artwork</span>
              </h3>

              {/* Close Button */}
              <button
                type="button"
                onClick={() => setIsShareModalOpen(false)}
                className="absolute top-4 right-4 w-8 h-8 border-2 border-black bg-white hover:bg-gray-100 font-extrabold text-lg flex items-center justify-center cursor-pointer shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:-translate-y-0.5 active:translate-y-0 active:shadow-none select-none"
                aria-label="Close share dialog"
              >
                ×
              </button>

              <div className="space-y-4">
                {/* Custom Caption Input */}
                <div>
                  <label htmlFor="custom-caption" className="block text-xs font-bold font-mono uppercase text-gray-700 mb-1.5">
                    1. Customize Your Social Post Caption
                  </label>
                  <textarea
                    id="custom-caption"
                    value={shareMessage}
                    onChange={(e) => setShareMessage(e.target.value)}
                    className="w-full h-24 p-2.5 border-2 border-black focus:outline-none rounded-none bg-amber-50/20 text-xs sm:text-sm font-bold font-mono focus:bg-white resize-none"
                    placeholder="Describe your design masterpiece..."
                  />
                </div>

                {/* Shared URL Prefilled Row */}
                <div>
                  <label htmlFor="share-url-preview" className="block text-xs font-bold font-mono uppercase text-gray-700 mb-1.5">
                    2. Shareable Config URL (With Embedded Settings)
                  </label>
                  <div className="flex border-2 border-black bg-gray-50 overflow-hidden text-xs font-mono">
                    <span className="bg-gray-200 px-3 py-2 border-r-2 border-black font-extrabold select-none truncate max-w-[120px]">
                      URL
                    </span>
                    <input
                      id="share-url-preview"
                      type="text"
                      readOnly
                      value={getShareUrl()}
                      className="w-full px-3 py-1 bg-transparent focus:outline-none select-all truncate text-[11px]"
                    />
                  </div>
                </div>

                {/* Social Share Badges / Links */}
                <div>
                  <label className="block text-xs font-bold font-mono uppercase text-gray-700 mb-2">
                    3. Launch Direct To Social Platforms
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <a
                      href={getXShareLink()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="py-3 px-2 border-2 border-black bg-[#1DA1F2]/10 hover:bg-[#1DA1F2]/20 text-black font-extrabold uppercase text-xs flex flex-col items-center justify-center gap-1.5 transition-all shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:-translate-y-0.5 hover:shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] active:translate-y-0 active:shadow-none cursor-pointer"
                    >
                      <svg className="w-4 h-4 text-[#1DA1F2]" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                      </svg>
                      <span>Twitter / X</span>
                    </a>

                    <a
                      href={getFacebookShareLink()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="py-3 px-2 border-2 border-black bg-[#1877F2]/10 hover:bg-[#1877F2]/20 text-black font-extrabold uppercase text-xs flex flex-col items-center justify-center gap-1.5 transition-all shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:-translate-y-0.5 hover:shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] active:translate-y-0 active:shadow-none cursor-pointer"
                    >
                      <svg className="w-4 h-4 text-[#1877F2]" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path fillRule="evenodd" d="M22 12c0-5.523-4.477-10-10-10S2 6.477 2 12c0 4.991 3.657 9.128 8.438 9.878v-6.987h-2.54V12h2.54V9.797c0-2.506 1.492-3.89 3.777-3.89 1.094 0 2.238.195 2.238.195v2.46h-1.26c-1.243 0-1.63.771-1.63 1.562V12h2.773l-.443 2.89h-2.33v6.988C18.343 21.128 22 16.991 22 12z" clipRule="evenodd" />
                      </svg>
                      <span>Facebook</span>
                    </a>

                    <a
                      href={getLinkedInShareLink()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="py-3 px-2 border-2 border-black bg-[#0A66C2]/10 hover:bg-[#0A66C2]/20 text-black font-extrabold uppercase text-xs flex flex-col items-center justify-center gap-1.5 transition-all shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:-translate-y-0.5 hover:shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] active:translate-y-0 active:shadow-none col-span-2 sm:col-span-1 cursor-pointer"
                    >
                      <svg className="w-4 h-4 text-[#0A66C2]" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path fillRule="evenodd" d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.779-1.75-1.75s.784-1.75 1.75-1.75 1.75.779 1.75 1.75-.784 1.75-1.75 1.75zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z" clipRule="evenodd" />
                      </svg>
                      <span>LinkedIn</span>
                    </a>
                  </div>
                </div>

                {/* Instant Actions / Quick Clipboard Copy Options */}
                <div className="flex flex-col sm:flex-row gap-2.5 pt-3.5 border-t border-black">
                  <button
                    type="button"
                    onClick={handleCopyShareUrl}
                    className="flex-1 py-2.5 border-2 border-black bg-white hover:bg-gray-100 text-xs font-bold uppercase transition-all shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:-translate-y-0.5 active:translate-y-0 active:shadow-none cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedShareLink ? 'Link Copied!' : 'Copy Share Link'}</span>
                  </button>
                  
                  <button
                    type="button"
                    onClick={handleQuickCopy}
                    className="flex-1 py-2.5 border-2 border-black bg-white hover:bg-gray-100 text-xs font-bold uppercase transition-all shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:-translate-y-0.5 active:translate-y-0 active:shadow-none cursor-pointer flex items-center justify-center gap-1.5 animate-pulse"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Full 3D Data URL</span>
                  </button>
                </div>

              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
};

export default App;
