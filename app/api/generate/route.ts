import { NextRequest, NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { GeneratedQRON, GenerateRequest, QRONMode, STYLE_PRESETS } from '@/lib/types';
import { generateId } from '@/lib/utils';

// Style prompt templates for different modes
const MODE_PROMPTS: Record<QRONMode, string> = {
  static: 'high quality, detailed, artistic QR code design',
  stereographic: '3D depth effect, stereoscopic, parallax layers',
  kinetic: 'motion blur, dynamic energy, flowing elements',
  holographic: 'holographic foil, iridescent, rainbow shift, prismatic',
  memory: 'ethereal, blockchain aesthetic, digital artifact, crystalline',
  echo: 'sound waves, audio visualization, sonic ripples',
  temporal: 'time-lapse, clock elements, flowing sand, temporal shift',
  reactive: 'responsive, adaptive, environment-aware, dynamic',
  layered: 'multi-layer, composite, depth, overlapping elements',
  dimensional: 'AR markers, spatial, 3D space, dimensional portal',
  living: 'organic, evolving, alive, breathing, cellular',
};

export async function POST(request: NextRequest) {
  const startTime = Date.now();

  try {
    const body: GenerateRequest = await request.json();
    const { targetUrl, mode, style, prompt } = body;

    // Validate required fields
    if (!targetUrl) {
      return NextResponse.json(
        { success: false, error: 'Target URL is required' },
        { status: 400 }
      );
    }

    // Check for Replicate API key
    const replicateKey = process.env.REPLICATE_API_TOKEN || process.env.REPLICATE_API_DEFAULT;
    if (!replicateKey) {
      return NextResponse.json(
        { success: false, error: 'Replicate API key not configured' },
        { status: 500 }
      );
    }

    // Generate base QR code as data URL
    const qrDataUrl = await QRCode.toDataURL(targetUrl, {
      errorCorrectionLevel: 'H',
      margin: 1,
      width: 512,
      color: {
        dark: '#000000',
        light: '#ffffff',
      },
    });

    // Build the AI prompt
    const stylePreset = STYLE_PRESETS.find(p => p.id === style);
    const stylePrompt = stylePreset?.prompt || 'modern, sleek design';
    const modePrompt = MODE_PROMPTS[mode] || MODE_PROMPTS.static;
    
    const fullPrompt = prompt 
      ? `${prompt}, ${modePrompt}, ${stylePrompt}, QR code art, scannable`
      : `${modePrompt}, ${stylePrompt}, QR code art, beautiful, scannable, high contrast`;

    // Use Replicate's Stable Diffusion model for QR code generation
    // Using the popular QR Code AI Art model
    const response = await fetch('https://api.replicate.com/v1/predictions', {
      method: 'POST',
      headers: {
        'Authorization': `Token ${replicateKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        // Using stable-diffusion for artistic generation
        // You can swap to a QR-specific model like "zylim0702/qr_code_ai_art"
        version: "39ed52f2a78e934b3ba6e2a89f5b1c712de7dfea535525255b1aa35c5565e08b",
        input: {
          prompt: fullPrompt,
          negative_prompt: "blurry, low quality, distorted, unreadable, text, watermark, ugly, deformed",
          width: 768,
          height: 768,
          num_outputs: 1,
          num_inference_steps: 30,
          guidance_scale: 7.5,
          scheduler: "K_EULER",
        },
      }),
    });

    if (!response.ok) {
      const errorData = await response.json();
      console.error('Replicate API error:', errorData);
      throw new Error(errorData.detail || 'Replicate API error');
    }

    const prediction = await response.json();

    // Poll for completion (Replicate is async)
    let result = prediction;
    let attempts = 0;
    const maxAttempts = 60; // 60 seconds max

    while (result.status !== 'succeeded' && result.status !== 'failed' && attempts < maxAttempts) {
      await new Promise(resolve => setTimeout(resolve, 1000)); // Wait 1 second
      
      const pollResponse = await fetch(`https://api.replicate.com/v1/predictions/${prediction.id}`, {
        headers: {
          'Authorization': `Token ${replicateKey}`,
        },
      });
      
      result = await pollResponse.json();
      attempts++;
    }

    if (result.status === 'failed') {
      throw new Error(result.error || 'Generation failed');
    }

    if (result.status !== 'succeeded') {
      throw new Error('Generation timed out');
    }

    const generationTime = (Date.now() - startTime) / 1000;

    // Get the generated image URL
    const imageUrl = Array.isArray(result.output) ? result.output[0] : result.output;

    // Build response
    const qron: GeneratedQRON = {
      id: generateId(),
      mode,
      targetUrl,
      imageUrl: imageUrl || qrDataUrl, // Fallback to base QR if generation fails
      metadata: {
        prompt: fullPrompt,
        style: stylePreset?.name || 'Custom',
        seed: result.metrics?.predict_time,
        dimensions: { width: 768, height: 768 },
        aiModel: 'replicate/stable-diffusion',
        generationTime,
      },
      createdAt: new Date(),
    };

    return NextResponse.json({ success: true, qron });
  } catch (error) {
    console.error('Generation error:', error);
    return NextResponse.json(
      { 
        success: false, 
        error: error instanceof Error ? error.message : 'Generation failed' 
      },
      { status: 500 }
    );
  }
}

export async function GET() {
  return NextResponse.json({ 
    message: 'QRON Generation API',
    version: '2.0.0',
    provider: 'Replicate',
    modes: Object.keys(MODE_PROMPTS),
  });
}
