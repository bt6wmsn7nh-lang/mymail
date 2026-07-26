const $ = (selector) => document.querySelector(selector);
let messages = [];

async function request(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}

function setStatus(element, message, good = false) {
  element.textContent = message;
  element.style.color = good ? "#86efac" : "#fda4af";
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString([], {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit"
  });
}

async function boot() {
  const params = new URLSearchParams(location.search);
  if (params.get("error")) setStatus($("#loginStatus"), params.get("error"));

  const [config, session] = await Promise.all([
    request("/api/config"),
    request("/api/session")
  ]);

  $("#gmailButton").disabled = !config.gmailConfigured;
  if (!config.gmailConfigured) {
    $("#gmailButton small").textContent = "Add Google OAuth keys in .env";
  }

  const name = session.account?.email?.split("@")[0] || "you";
  $("#customAddress").textContent = `${name}@${config.customDomain}`;

  if (session.connected) showApp(session.account);
}

function showApp(account) {
  $("#loginView").classList.add("hidden");
  $("#appView").classList.remove("hidden");
  $("#accountEmail").textContent = account.email;
  loadMessages();
}

$("#gmailButton").addEventListener("click", () => {
  location.href = "/auth/google";
});

$("#provider").addEventListener("change", (event) => {
  $("#customFields").classList.toggle("hidden", event.target.value !== "custom");
});

$("#connectForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  setStatus($("#loginStatus"), "Checking your mailbox…", true);
  const provider = $("#provider").value;
  try {
    const result = await request("/api/connect/imap", {
      method: "POST",
      body: JSON.stringify({
        provider,
        email: $("#connectEmail").value.trim(),
        password: $("#connectPassword").value,
        custom: provider === "custom" ? {
          imapHost: $("#imapHost").value.trim(),
          imapPort: Number($("#imapPort").value),
          imapSecure: $("#imapSecure").checked,
          smtpHost: $("#smtpHost").value.trim(),
          smtpPort: Number($("#smtpPort").value),
          smtpSecure: $("#smtpSecure").checked
        } : undefined
      })
    });
    showApp(result);
  } catch (error) {
    setStatus($("#loginStatus"), error.message);
  }
});

async function loadMessages() {
  $("#messageList").innerHTML = '<div class="empty-state"><div class="loader"></div><p>Loading your inbox…</p></div>';
  try {
    const data = await request("/api/messages?limit=30");
    messages = data.messages || [];
    renderMessages(messages);
  } catch (error) {
    $("#messageList").innerHTML = `<div class="empty-state"><p>${escapeHtml(error.message)}</p></div>`;
  }
}

function renderMessages(items) {
  if (!items.length) {
    $("#messageList").innerHTML = '<div class="empty-state"><p>No inbox messages found.</p></div>';
    return;
  }
  $("#messageList").innerHTML = items.map((message) => `
    <article class="message" data-id="${escapeHtml(message.id)}">
      <div class="message-top">
        <b>${escapeHtml(message.from || "Unknown sender")}</b>
        <time>${escapeHtml(formatDate(message.date))}</time>
      </div>
      <h3>${escapeHtml(message.subject || "(No subject)")}</h3>
      <p>${escapeHtml(message.snippet || "Open to read this message.")}</p>
    </article>
  `).join("");

  document.querySelectorAll(".message").forEach((element) => {
    element.addEventListener("click", () => openMessage(element.dataset.id));
  });
}

async function openMessage(id) {
  $("#readerEmpty").classList.add("hidden");
  $("#readerContent").classList.remove("hidden");
  $("#readSubject").textContent = "Loading…";
  $("#readBody").textContent = "";
  $(".reader").classList.add("open");
  try {
    const message = await request(`/api/messages/${encodeURIComponent(id)}`);
    $("#readDate").textContent = formatDate(message.date);
    $("#readSubject").textContent = message.subject;
    $("#readFrom").textContent = `From: ${message.from}`;
    $("#readTo").textContent = message.to ? `To: ${message.to}` : "";
    $("#readBody").textContent = message.body;
  } catch (error) {
    $("#readSubject").textContent = "Could not open message";
    $("#readBody").textContent = error.message;
  }
}

$("#searchInput").addEventListener("input", (event) => {
  const query = event.target.value.toLowerCase().trim();
  renderMessages(messages.filter((message) =>
    [message.from, message.subject, message.snippet].join(" ").toLowerCase().includes(query)
  ));
});

$("#refreshButton").addEventListener("click", loadMessages);
$("#closeReader").addEventListener("click", () => $(".reader").classList.remove("open"));

$("#composeButton").addEventListener("click", () => $("#composeDialog").showModal());
$("#closeCompose").addEventListener("click", () => $("#composeDialog").close());

$("#sendForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  setStatus($("#sendStatus"), "Sending…", true);
  try {
    await request("/api/send", {
      method: "POST",
      body: JSON.stringify({
        to: $("#sendTo").value.trim(),
        subject: $("#sendSubject").value.trim(),
        body: $("#sendBody").value
      })
    });
    setStatus($("#sendStatus"), "Message sent.", true);
    setTimeout(() => {
      $("#composeDialog").close();
      $("#sendForm").reset();
      $("#sendStatus").textContent = "";
    }, 700);
  } catch (error) {
    setStatus($("#sendStatus"), error.message);
  }
});

$("#logoutButton").addEventListener("click", async () => {
  await request("/api/logout", { method: "POST" });
  location.href = "/";
});

boot().catch((error) => setStatus($("#loginStatus"), error.message));
