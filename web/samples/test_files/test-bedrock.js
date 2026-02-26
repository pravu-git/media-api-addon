/**
 * Test script to process an audio file with Bedrock integration
 * Usage: node test-bedrock.js <filePath>
 */

const http = require('http');

const filePath = process.argv[2] || 'C:\\Users\\CEPL\\Desktop\\works\\f1\\meet-media-api-samples\\web\\samples\\recordings\\f9295783-fd34-4a87-b5a0-c8cd78969246-1769054007427.webm';

const postData = JSON.stringify({
  filePath: filePath,
  meetingInfo: {
    meetingId: 'test-meeting-' + Date.now(),
    meetingTitle: 'Test Meeting',
    startTime: new Date().toISOString()
  }
});

const options = {
  hostname: 'localhost',
  port: 3000,
  path: '/test-process-audio',
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(postData)
  }
};

console.log('🧪 Testing Bedrock integration with audio file...');
console.log(`📁 File: ${filePath}`);
console.log('⏳ Processing (this may take a while for transcription and summarization)...\n');

const req = http.request(options, (res) => {
  let data = '';

  res.on('data', (chunk) => {
    data += chunk;
  });

  res.on('end', () => {
    try {
      const result = JSON.parse(data);
      console.log('\n✅ Response received:');
      console.log(JSON.stringify(result, null, 2));
      
      if (result.success) {
        console.log('\n🎉 Success! Summary generated via Bedrock.');
        if (result.summaryLength) {
          console.log(`📝 Summary length: ${result.summaryLength} characters`);
        }
      } else {
        console.log('\n❌ Processing failed:', result.error);
      }
    } catch (err) {
      console.error('\n❌ Error parsing response:', err.message);
      console.log('Raw response:', data);
    }
  });
});

req.on('error', (err) => {
  console.error('\n❌ Request error:', err.message);
  console.log('\n💡 Make sure the server is running:');
  console.log('   cd meet-media-api-samples\\web\\samples');
  console.log('   node express.js');
});

req.write(postData);
req.end();

