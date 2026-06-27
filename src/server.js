import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { handleIncomingMessage, resetSession } from './bot.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

// Resolve directories for ES modules
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.join(__dirname, '..');

app.use((req, res, next) => {
  console.log(`[HTTP] ${req.method} ${req.url}`);
  next();
});

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve static frontend files from 'public' directory
app.use(express.static(path.join(projectRoot, 'public')));

// Mock CRM database
const recentLeads = [];

// API Endpoint for Simulator UI Chat
app.post('/api/chat', (req, res) => {
  const { sessionId, message, location } = req.body;
  if (!sessionId) {
    return res.status(400).json({ error: 'sessionId is required' });
  }

  const result = handleIncomingMessage(sessionId, message, location ? { location } : null);

  // If CRM payload was generated, push it to our mock CRM endpoint
  if (result.crmPayload) {
    saveLeadAndNotify(result.crmPayload); // Add and notify admin
  }

  res.json(result);
});

// API Endpoint to Reset Chat Simulator Session
app.post('/api/chat/reset', (req, res) => {
  const { sessionId } = req.body;
  if (!sessionId) {
    return res.status(400).json({ error: 'sessionId is required' });
  }

  const session = resetSession(sessionId);
  const welcomeResult = handleIncomingMessage(sessionId, ''); // trigger welcome text
  res.json({
    message: 'Session reset successful',
    responses: welcomeResult.responses,
    state: welcomeResult.state,
    sessionData: welcomeResult.sessionData
  });
});

// Production Twilio WhatsApp Webhook
// Twilio sends a POST request with FormUrlEncoded parameters:
// From: whatsapp:+1234567890
// Body: User message text
// Latitude & Longitude: If a location pin is sent
app.post('/api/webhook/twilio', (req, res) => {
  const from = req.body.From; // e.g. whatsapp:+14155238886
  const body = req.body.Body || '';
  const lat = req.body.Latitude;
  const lng = req.body.Longitude;

  if (!from) {
    return res.status(400).send('Missing sender info');
  }

  let locationMetadata = null;
  if (lat && lng) {
    locationMetadata = {
      latitude: parseFloat(lat),
      longitude: parseFloat(lng)
    };
  }

  // Handle message through state machine
  const result = handleIncomingMessage(from, body, locationMetadata);

  // If CRM payload was generated, push it to mock CRM database
  if (result.crmPayload) {
    saveLeadAndNotify(result.crmPayload);
  }

  // Respond with Twilio Markup XML (TwiML)
  res.header('Content-Type', 'text/xml');
  
  let twiml = '<Response>';
  result.responses.forEach(resp => {
    // Replace markdown bold (*text*) with standard formatting or leave for WhatsApp rendering
    // WhatsApp automatically renders *text* as bold and _text_ as italics.
    twiml += `<Message><Body>${escapeXml(resp)}</Body></Message>`;
  });
  twiml += '</Response>';

  res.send(twiml);
});

// Mock CRM endpoints (to demonstrate webhook dispatch)
app.post('/api/webhook/mock-crm', (req, res) => {
  const lead = req.body;
  recentLeads.unshift(lead);
  console.log('CRM Webhook received new lead ticket:', JSON.stringify(lead, null, 2));
  res.status(200).json({ success: true, message: 'Lead added to CRM database' });
});

app.get('/api/webhook/mock-crm', (req, res) => {
  res.json(recentLeads);
});

// Meta WhatsApp Cloud API Webhook Verification (GET)
app.get('/api/webhook/whatsapp', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  // Check matching token configured in your dashboard
  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN || 'sparkcharge_token_123';

  if (mode && token) {
    if (mode === 'subscribe' && token === verifyToken) {
      console.log('✨ Meta Webhook verified successfully!');
      res.status(200).send(challenge);
    } else {
      res.sendStatus(403);
    }
  } else {
    res.sendStatus(400);
  }
});

// Meta WhatsApp Cloud API Message Webhook Handler (POST)
app.post('/api/webhook/whatsapp', async (req, res) => {
  const body = req.body;

  // Verify this is a WhatsApp API webhook request
  if (body.object === 'whatsapp_business_account') {
    try {
      if (
        body.entry &&
        body.entry[0].changes &&
        body.entry[0].changes[0].value.messages &&
        body.entry[0].changes[0].value.messages[0]
      ) {
        const message = body.entry[0].changes[0].value.messages[0];
        const from = message.from; // Sender's phone number
        
        let msgText = '';
        let locationMetadata = null;

        // Parse Message Types (Text or Location)
        if (message.type === 'text') {
          msgText = message.text.body;
        } else if (message.type === 'location') {
          locationMetadata = {
            latitude: parseFloat(message.location.latitude),
            longitude: parseFloat(message.location.longitude)
          };
          msgText = `Coordinates: ${locationMetadata.latitude}, ${locationMetadata.longitude}`;
        }

        // Run through chatbot state machine
        const result = handleIncomingMessage(from, msgText, locationMetadata);

        // If booking completed, register in local mock CRM database
        if (result.crmPayload) {
          await saveLeadAndNotify(result.crmPayload);
        }

        // Send all bot responses sequentially
        for (const resp of result.responses) {
          await sendWhatsAppCloudMessage(from, resp);
        }
      }
    } catch (err) {
      console.error('Error handling Meta Webhook message:', err);
    }
    res.sendStatus(200);
  } else {
    res.sendStatus(404);
  }
});

// Helper function to dispatch message back via Meta Cloud API REST call
async function sendWhatsAppCloudMessage(to, text) {
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const token = process.env.WHATSAPP_ACCESS_TOKEN;

  if (!phoneId || !token) {
    console.warn(`⚠️ Meta credentials missing. Message NOT sent to ${to}: "${text.substring(0, 30)}..."`);
    return;
  }

  const url = `https://graph.facebook.com/v18.0/${phoneId}/messages`;
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: to,
        type: 'text',
        text: { body: text }
      })
    });
    
    const resData = await response.json();
    if (resData.error) {
      console.error('❌ Meta API send error:', resData.error);
    } else {
      console.log(`✉️ Message sent successfully to ${to}`);
    }
  } catch (err) {
    console.error('❌ Failed to connect to Meta Graph API:', err);
  }
}

// Admin Notifications Dispatcher
async function sendAdminNotification(lead) {
  const adminPhone = process.env.ADMIN_PHONE_NUMBER;
  const telegramChatId = process.env.TELEGRAM_CHAT_ID;

  const mapsUrl = lead.service_details.pickup_location.google_maps_url;
  const address = lead.service_details.pickup_location.address_text;
  const locationDisplay = mapsUrl ? `${address} (${mapsUrl})` : address;

  const msg = `🔔 *New EV Pickup Booking Request!*\n\n` +
              `👤 *Customer Name:* ${lead.customer.name}\n` +
              `📞 *Phone Number:* ${lead.customer.phone}\n` +
              `🚗 *Vehicle:* ${lead.service_details.vehicle_make_model}\n` +
              `🔋 *Battery Estimate:* ${lead.service_details.current_battery_estimate}%\n` +
              `📍 *Pickup Location:* ${locationDisplay}\n` +
              `📅 *Preferred Time:* ${lead.service_details.preferred_pickup_time}\n\n` +
              `*Status:* Pending driver verification.`;

  if (adminPhone) {
    console.log(`Sending WhatsApp admin alert to ${adminPhone}...`);
    await sendWhatsAppCloudMessage(adminPhone, msg);
  }

  if (telegramChatId) {
    console.log(`Sending Telegram admin alert to chat ${telegramChatId}...`);
    await sendTelegramMessage(telegramChatId, msg);
  }
}

async function sendTelegramMessage(chatId, text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token || !chatId) return;

  const url = `https://api.telegram.org/bot${token}/sendMessage`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: text,
        parse_mode: 'Markdown'
      })
    });
    const resData = await res.json();
    if (!resData.ok) {
      console.error('❌ Telegram API send error:', resData.description);
    } else {
      console.log('✉️ Telegram admin alert sent successfully');
    }
  } catch (err) {
    console.error('❌ Failed to send Telegram message:', err);
  }
}

async function saveLeadAndNotify(lead) {
  recentLeads.unshift(lead);
  await sendAdminNotification(lead);
}


// Helper function to escape XML characters
function escapeXml(unsafe) {
  return unsafe.replace(/[<>&'"]/g, (c) => {
    switch (c) {
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '&': return '&amp;';
      case '\'': return '&apos;';
      case '"': return '&quot;';
      default: return c;
    }
  });
}

// Start Server
app.listen(PORT, () => {
  console.log(`==================================================`);
  console.log(`⚡ EV Charger Bot Server is running on port ${PORT}`);
  console.log(`🔌 Web Simulator: http://localhost:${PORT}`);
  console.log(`🔗 Twilio Webhook: http://localhost:${PORT}/api/webhook/twilio`);
  console.log(`==================================================`);
});
