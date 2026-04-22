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
                  '{"valid": false, "reason": "bri
