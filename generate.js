// Netlify serverless function — proxies image generation to OpenAI
// API key is stored in Netlify environment variables, never exposed to the client

const https = require('https');

exports.handler = async function(event) {
  // Only allow POST
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed' }) };
  }

  // CORS headers
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json'
  };

  // Handle preflight
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers, body: '' };
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return { statusCode: 500, headers, body: JSON.stringify({ error: 'API key not configured' }) };
  }

  let body;
  try {
    body = JSON.parse(event.body);
  } catch(e) {
    return { statusCode: 400, headers, body: JSON.stringify({ error: 'Invalid request body' }) };
  }

  const { room_image, floor_image, prompt } = body;

  if (!room_image || !prompt) {
    return { statusCode: 400, headers, body: JSON.stringify({ error: 'Missing room_image or prompt' }) };
  }

  try {
    // Build multipart form data manually
    const boundary = '----FormBoundary' + Math.random().toString(36).slice(2);
    
    // Room image
    const roomBuffer = Buffer.from(room_image, 'base64');
    
    let formParts = [];
    
    // Model
    formParts.push(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="model"\r\n\r\n` +
      `gpt-image-1`
    );
    
    // Prompt
    formParts.push(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="prompt"\r\n\r\n` +
      prompt
    );

    // N
    formParts.push(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="n"\r\n\r\n` +
      `1`
    );

    // Size
    formParts.push(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="size"\r\n\r\n` +
      `1024x1024`
    );

    // Quality
    formParts.push(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="quality"\r\n\r\n` +
      `medium`
    );

    // Build binary parts for images
    const textPart = formParts.join('\r\n') + '\r\n';
    const textBuffer = Buffer.from(textPart, 'utf-8');

    // Room image part
    const roomHeader = Buffer.from(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="image[]"; filename="room.png"\r\n` +
      `Content-Type: image/png\r\n\r\n`,
      'utf-8'
    );

    let buffers = [textBuffer, roomHeader, roomBuffer];

    // Floor image part (if provided)
    if (floor_image) {
      const floorBuffer = Buffer.from(floor_image, 'base64');
      const floorHeader = Buffer.from(
        `\r\n--${boundary}\r\n` +
        `Content-Disposition: form-data; name="image[]"; filename="floor.png"\r\n` +
        `Content-Type: image/png\r\n\r\n`,
        'utf-8'
      );
      buffers.push(floorHeader, floorBuffer);
    }

    // Closing boundary
    const closingBoundary = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf-8');
    buffers.push(closingBoundary);

    const fullBody = Buffer.concat(buffers);

    // Make request to OpenAI
    const result = await new Promise((resolve, reject) => {
      const req = https.request({
        hostname: 'api.openai.com',
        path: '/v1/images/edits',
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'Content-Length': fullBody.length
        },
        timeout: 120000
      }, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          try {
            resolve({ statusCode: res.statusCode, body: JSON.parse(data) });
          } catch(e) {
            reject(new Error('Failed to parse OpenAI response'));
          }
        });
      });

      req.on('error', reject);
      req.on('timeout', () => { req.destroy(); reject(new Error('Request timeout')); });
      req.write(fullBody);
      req.end();
    });

    if (result.body.error) {
      return {
        statusCode: 400,
        headers,
        body: JSON.stringify({ error: result.body.error.message || 'OpenAI error' })
      };
    }

    if (!result.body.data || !result.body.data[0]) {
      return {
        statusCode: 500,
        headers,
        body: JSON.stringify({ error: 'No image returned from OpenAI' })
      };
    }

    const item = result.body.data[0];
    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ image: item.b64_json || null, url: item.url || null })
    };

  } catch(err) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: err.message || 'Server error' })
    };
  }
};
