// SparkCharge WhatsApp Simulator App Script

const sessionId = 'sim-' + Math.random().toString(36).substring(2, 10);
let currentState = 'STATE_WELCOME';

// DOM Elements
const chatMessages = document.getElementById('chat-messages');
const inputMessage = document.getElementById('input-message');
const btnSend = document.getElementById('btn-send');
const btnReset = document.getElementById('btn-reset');
const btnAttach = document.getElementById('btn-attach');
const typingIndicator = document.getElementById('typing-indicator');

const lblCurrentState = document.getElementById('lbl-current-state');
const stateJsonOutput = document.getElementById('state-json-output');
const crmLeadCount = document.getElementById('crm-lead-count');
const leadTicketsContainer = document.getElementById('lead-tickets-container');

// Modal Elements
const locationModal = document.getElementById('location-modal');
const btnCloseModal = document.getElementById('btn-close-modal');
const btnCancelLocation = document.getElementById('btn-cancel-location');
const btnSubmitLocation = document.getElementById('btn-submit-location');
const presetBtns = document.querySelectorAll('.preset-btn');
const customLat = document.getElementById('custom-lat');
const customLng = document.getElementById('custom-lng');

// Init application
document.addEventListener('DOMContentLoaded', () => {
  resetChatSession();
  setupEventListeners();
  pollCRMLeads();
  setInterval(pollCRMLeads, 4000); // Check for CRM tickets every 4s
});

function setupEventListeners() {
  // Send message on click
  btnSend.addEventListener('click', sendMessage);

  // Send message on Enter key
  inputMessage.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      sendMessage();
    }
  });

  // Reset chat
  btnReset.addEventListener('click', resetChatSession);

  // Attach Location Pin Modal
  btnAttach.addEventListener('click', () => {
    locationModal.style.display = 'flex';
  });

  btnCloseModal.addEventListener('click', closeModal);
  btnCancelLocation.addEventListener('click', closeModal);

  // Preset location clicks
  presetBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      customLat.value = btn.dataset.lat;
      customLng.value = btn.dataset.lng;
      submitLocation(parseFloat(btn.dataset.lat), parseFloat(btn.dataset.lng), btn.textContent.trim());
    });
  });

  btnSubmitLocation.addEventListener('click', () => {
    const lat = parseFloat(customLat.value);
    const lng = parseFloat(customLng.value);
    submitLocation(lat, lng, `📍 Coordinates (${lat.toFixed(4)}, ${lng.toFixed(4)})`);
  });
}

function closeModal() {
  locationModal.style.display = 'none';
}

// Reset Session API call
async function resetChatSession() {
  chatMessages.innerHTML = '';
  showTyping(true);
  
  try {
    const res = await fetch('/api/chat/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId })
    });
    const data = await res.json();
    
    showTyping(false);
    updateStateInspector(data.state, { name: null, vehicle: null, battery: null, location: null, datetime: null });
    
    // Display Bot responses
    data.responses.forEach(text => {
      appendMessage(text, 'incoming');
    });
  } catch (err) {
    showTyping(false);
    appendMessage('❌ Failed to connect to server. Ensure backend is running.', 'incoming');
    console.error(err);
  }
}

// Send standard message API call
async function sendMessage() {
  const text = inputMessage.value.trim();
  if (!text) return;

  // Clear Input field
  inputMessage.value = '';

  // Append outgoing message
  appendMessage(text, 'outgoing');
  showTyping(true);

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, message: text })
    });
    const data = await res.json();
    
    showTyping(false);
    
    // Process response
    if (data.responses) {
      data.responses.forEach(botMsg => {
        appendMessage(botMsg, 'incoming');
      });
    }

    // Fetch and display updated session data
    fetchSessionState();
    
    if (data.crmPayload) {
      pollCRMLeads();
    }
  } catch (err) {
    showTyping(false);
    appendMessage('❌ Server error occurred.', 'incoming');
    console.error(err);
  }
}

// Send simulated location attachment
async function submitLocation(lat, lng, name) {
  closeModal();
  showTyping(true);

  // Append simulated map pin to chat UI
  appendLocationMessage(lat, lng, name);

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId,
        message: `Coordinates: ${lat}, ${lng}`,
        location: { lat, lng }
      })
    });
    const data = await res.json();

    showTyping(false);

    if (data.responses) {
      data.responses.forEach(botMsg => {
        appendMessage(botMsg, 'incoming');
      });
    }

    fetchSessionState();
    
    if (data.crmPayload) {
      pollCRMLeads();
    }
  } catch (err) {
    showTyping(false);
    appendMessage('❌ Server error sending location.', 'incoming');
    console.error(err);
  }
}

// Helper to poll current CRM leads
async function pollCRMLeads() {
  try {
    const res = await fetch('/api/webhook/mock-crm');
    const leads = await res.json();
    
    crmLeadCount.textContent = leads.length;
    
    if (leads.length === 0) {
      leadTicketsContainer.innerHTML = `
        <div class="empty-leads-state">
          <i class="fa-solid fa-inbox"></i>
          <p>No bookings submitted yet. Complete the conversation flow to trigger a CRM ticket!</p>
        </div>
      `;
      return;
    }

    leadTicketsContainer.innerHTML = '';
    leads.forEach(lead => {
      const ticket = document.createElement('div');
      ticket.className = 'lead-ticket';
      
      const formattedTime = new Date(lead.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const address = lead.service_details.pickup_location.address_text;
      const mapsUrl = lead.service_details.pickup_location.google_maps_url;
      const coords = lead.service_details.pickup_location.coordinates;

      let locationDisplay = address;
      if (mapsUrl) {
        locationDisplay = `<a href="${mapsUrl}" target="_blank"><i class="fa-solid fa-arrow-up-right-from-square"></i> Pin: ${address}</a>`;
      }

      ticket.innerHTML = `
        <div class="ticket-top">
          <span class="ticket-name">${escapeHtml(lead.customer.name)}</span>
          <span class="ticket-time">${formattedTime}</span>
        </div>
        <div class="ticket-details">
          <div class="detail-item">
            <span>Phone</span>
            <strong>${escapeHtml(lead.customer.phone)}</strong>
          </div>
          <div class="detail-item">
            <span>Vehicle</span>
            <strong>${escapeHtml(lead.service_details.vehicle_make_model)}</strong>
          </div>
          <div class="detail-item">
            <span>Battery Estimate</span>
            <strong>🔋 ${lead.service_details.current_battery_estimate}%</strong>
          </div>
          <div class="detail-item">
            <span>Pickup Time</span>
            <strong>📅 ${escapeHtml(lead.service_details.preferred_pickup_time)}</strong>
          </div>
          <div class="detail-item detail-item-full">
            <span>Pickup Location</span>
            <strong>${locationDisplay}</strong>
          </div>
        </div>
      `;
      leadTicketsContainer.appendChild(ticket);
    });
  } catch (err) {
    console.error('Error fetching CRM leads:', err);
  }
}

// Fetch session state for inspector panel
async function fetchSessionState() {
  try {
    // Send empty payload just to check state in simulator (or we could expose a GET state API. For now, since `/api/chat` with empty text handles it gracefully)
    // Actually we can do a mock message or just inspect what the state of variables is.
    // In our backend, we don't have a direct session getter API. Let's send an empty string which returns current state without changing it.
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, message: '' })
    });
    const data = await res.json();
    
    // But empty message might run the FSM. Actually, to inspect session state, we can write a quick custom endpoint or do a trick.
    // To make it super neat, we can just request the mock JSON. Let's make sure our inspector gets the state.
    // Wait, the `/api/chat` returns state & CRM payload. Let's update the state UI.
    lblCurrentState.textContent = data.state;
  } catch (err) {
    console.error(err);
  }
}

// Helper to fetch session state by updating inspector
function updateStateInspector(state, dataObj) {
  lblCurrentState.textContent = state;
  currentState = state;
  
  // Format details
  const inspectorObj = {
    sessionId: sessionId,
    currentState: state,
    collectedData: dataObj,
    sessionValidity: "ACTIVE"
  };
  
  stateJsonOutput.textContent = JSON.stringify(inspectorObj, null, 2);
}

// We override `fetchSessionState` to update the actual details in the inspector based on bot variables.
// To do this properly, let's write a GET `/api/session/:id` endpoint or return the complete session variables on every `/api/chat` response.
// Ah! In our `bot.js`, the session object has `data` which has `name`, `vehicle`, etc.
// Let's modify our `src/server.js` and `src/bot.js` so that `/api/chat` returns the entire `session` details!
// Yes, returning `{ responses, state, data: session.data, crmPayload }` from `bot.js` is much cleaner!
// Let's do that. We will update `app.js` first to expect `data` in the response.

async function fetchSessionState() {
  // We can just rely on the response of the last send message to update the inspector
}

// Append text message to Chat UI
function appendMessage(text, direction) {
  const bubble = document.createElement('div');
  bubble.className = `msg-bubble msg-${direction}`;
  
  // Format markdown bold: *text* -> <strong>text</strong>
  // and italics: _text_ -> <em>text</em>
  let formattedText = escapeHtml(text)
    .replace(/\*(.*?)\*/g, '<strong>$1</strong>')
    .replace(/_(.*?)_/g, '<em>$1</em>')
    .replace(/\n/g, '<br>');
  
  const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  
  bubble.innerHTML = `
    <div class="msg-content">${formattedText}</div>
    <span class="msg-time">${time}</span>
  `;
  
  chatMessages.appendChild(bubble);
  scrollToBottom();
}

// Append Location Pin to Chat UI (simulated outgoing attachment)
function appendLocationMessage(lat, lng, name) {
  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble msg-outgoing';
  
  const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  
  bubble.innerHTML = `
    <div class="msg-content">
      Sent Location Pin 📍
      <div class="msg-location-pin">
        <i class="fa-solid fa-map-pin"></i>
        <div>
          <strong>${escapeHtml(name)}</strong><br>
          <span style="font-size:0.75rem; color:#a7f3d0;">Lat: ${lat.toFixed(4)}, Lng: ${lng.toFixed(4)}</span><br>
          <a href="https://maps.google.com/?q=${lat},${lng}" target="_blank">View on Google Maps</a>
        </div>
      </div>
    </div>
    <span class="msg-time">${time}</span>
  `;
  
  chatMessages.appendChild(bubble);
  scrollToBottom();
}

function showTyping(show) {
  if (show) {
    chatMessages.appendChild(typingIndicator);
    typingIndicator.style.display = 'flex';
  } else {
    typingIndicator.style.display = 'none';
  }
  scrollToBottom();
}

function scrollToBottom() {
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

function escapeHtml(unsafe) {
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// Hook into responses from server to update inspector state
const originalFetch = window.fetch;
window.fetch = async function(...args) {
  const response = await originalFetch(...args);
  
  // Intercept chat API calls to update state inspector
  if (args[0] === '/api/chat' || args[0] === '/api/chat/reset') {
    // Clone response so we don't consume its body
    const clone = response.clone();
    try {
      const data = await clone.json();
      if (data.state) {
        // Fetch session details returned by API.
        // Wait, did the server return data.sessionData?
        // Let's inspect the payload. If not, we will modify bot.js and server.js to return the session.data object.
        updateStateInspector(data.state, data.sessionData || {});
      }
    } catch (e) {
      console.warn("Inspector hook error:", e);
    }
  }
  return response;
};
