// Netlify function — validates if an image shows a room with visible floor
const https = require('https');

exports.handler = async function(event) {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed' }) };
  }

  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json'
  };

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
    return { statusCode: 400, headers, body: JSON.stringify({ error: 'Invalid request' }) };
  }

  const { image } = body;
  if (!image) {
    return { statusCode: 400, headers, body: JSON.stringify({ error: 'No image provided' }) };
  }

  try {
    const payload = JSON.stringify({
      model: 'gpt-4o-mini',
      max_tokens: 150,
      messages: [{
        role: 'user',
        content: [
          {
            type: 'image_url',
            image_url: { url: 'data:image/jpeg;base64,' + image, detail: 'low' }
          },
          {
            type: 'text',
            text: 'Analyze this image. Does it show an interior room or space where a FLOOR is clearly visible? ' +
                  'The floor must be a significant portion of the image. ' +
                  'Respond ONLY with a JSON object, no markdown: ' +
                  '{"valid": true, "reason": "brief description"} if it shows a room with visible floor, or ' +
                  '{"valid": false, "reason": "brief explanation in Spanish of why it is not suitable and what kind of photo to upload instead"}'
          }
        ]
      }]
    });

    const result = await new Promise((resolve, reject) => {
      const req = https.request({
        hostname: 'api.openai.com',
        path: '/v1/chat/completions',
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + apiKey,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload)
        },
        timeout: 30000
      }, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          try { resolve(JSON.parse(data)); }
          catch(e) { reject(new Error('Failed to parse response')); }
        });
      });
      req.on('error', reject);
      req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
      req.write(payload);
      req.end();
    });

    if (result.error) {
      return { statusCode: 400, headers, body: JSON.stringify({ valid: true, reason: 'Could not validate' }) };
    }

    const text = result.choices && result.choices[0] && result.choices[0].message
      ? result.choices[0].message.content : '';

    // Parse the JSON response
    let validation;
    try {
      const jsonStart = text.indexOf('{');
      const jsonEnd = text.lastIndexOf('}');
      if (jsonStart >= 0 && jsonEnd >= 0) {
        validation = JSON.parse(text.slice(jsonStart, jsonEnd + 1));
      } else {
        validation = { valid: true, reason: 'Could not parse validation' };
      }
    } catch(e) {
      validation = { valid: true, reason: 'Could not parse validation' };
    }

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify(validation)
    };

  } catch(err) {
    // On error, allow the image through (don't block the user)
    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ valid: true, reason: 'Validation skipped' })
    };
  }
};
