#!/usr/bin/env node
/**
 * Stranger — anonymous random chat prototype (zero dependencies, Node 18+).
 *
 *   node server.js                 # http://localhost:3000
 *   PORT=8080 ADMIN_KEY=abc node server.js
 *
 * Transport: Server-Sent Events (server -> browser) + fetch POST (browser -> server).
 * No accounts, no database. Messages are relayed in memory and never written to disk.
 * The owner dashboard keeps the last few messages of each live pair in RAM only.
 */

'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');

// all page files are embedded below so the app is a single file to deploy
const EMBEDDED = {"/index.html":"<!doctype html>\n<html lang=\"en\">\n  <head>\n    <meta charset=\"utf-8\" />\n    <meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\" />\n    <meta name=\"theme-color\" content=\"#0a0b10\" />\n    <meta name=\"description\" content=\"Two strangers. One chat. Press start and talk to someone new. No account, no name, nothing stored.\" />\n    <title>Stranger — two strangers, one chat</title>\n    <link rel=\"icon\" href=\"/favicon.svg\" type=\"image/svg+xml\" />\n    <link rel=\"stylesheet\" href=\"/styles.css\" />\n  </head>\n  <body>\n    <div class=\"app\">\n      <div class=\"glow glow-1\" aria-hidden=\"true\"></div>\n      <div class=\"glow glow-2\" aria-hidden=\"true\"></div>\n      <!-- ===================== LANDING ===================== -->\n      <section class=\"screen landing\" id=\"landing\">\n        <header class=\"topbar\">\n          <div class=\"brand\">\n            <span class=\"brand-dot\"></span>\n            <span class=\"brand-name\">stranger</span>\n          </div>\n          <span class=\"pill\" id=\"online-pill\">\n            <span class=\"pill-dot\"></span><span id=\"online-count\">…</span> online\n          </span>\n        </header>\n\n        <main class=\"hero\">\n          <div class=\"orb\" aria-hidden=\"true\">\n            <span class=\"orb-ring\"></span>\n            <span class=\"orb-ring orb-ring-2\"></span>\n            <span class=\"orb-core\">?</span>\n          </div>\n\n          <h1>Two strangers.<br /><span class=\"grad\">One chat.</span></h1>\n          <p class=\"sub\">\n            Press start and you're talking to someone new, somewhere in the world.\n            No account, no name, and nothing is saved once a chat ends.\n          </p>\n\n          <button class=\"btn btn-primary btn-xl\" id=\"start-btn\">\n            <span>Start chatting</span>\n            <svg viewBox=\"0 0 24 24\" width=\"20\" height=\"20\" aria-hidden=\"true\">\n              <path d=\"M5 12h12M13 6l6 6-6 6\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" />\n            </svg>\n          </button>\n\n          <ul class=\"facts\">\n            <li><span class=\"tick\">✓</span> Text only, no sign-up</li>\n            <li><span class=\"tick\">✓</span> Skip to a new stranger anytime</li>\n            <li><span class=\"tick\">✓</span> Messages never touch a database</li>\n          </ul>\n        </main>\n\n        <footer class=\"landing-foot\">\n          <p class=\"tiny\">Be kind. This is a prototype: no moderation, and chats may be reviewed.</p>\n        </footer>\n      </section>\n\n      <!-- ===================== CHAT ===================== -->\n      <section class=\"screen chat is-hidden\" id=\"chat\">\n        <header class=\"chat-head\">\n          <button class=\"btn btn-ghost\" id=\"leave-btn\" title=\"Leave chat\" aria-label=\"Leave chat\">\n            <svg viewBox=\"0 0 24 24\" width=\"22\" height=\"22\" aria-hidden=\"true\">\n              <path d=\"M15 18l-6-6 6-6\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" />\n            </svg>\n          </button>\n          <div class=\"peer\">\n            <span class=\"peer-avatar\" id=\"peer-avatar\">?</span>\n            <div class=\"peer-meta\">\n              <span class=\"peer-name\" id=\"peer-name\">Stranger</span>\n              <span class=\"peer-status\" id=\"peer-status\">\n                <span class=\"status-dot\"></span><span id=\"peer-status-text\">looking for someone…</span>\n              </span>\n            </div>\n          </div>\n          <div class=\"head-actions\">\n            <button class=\"btn btn-next\" id=\"next-btn\">\n              Next\n              <svg viewBox=\"0 0 24 24\" width=\"18\" height=\"18\" aria-hidden=\"true\">\n                <path d=\"M4 12h13M12 5l7 7-7 7\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" />\n              </svg>\n            </button>\n          </div>\n        </header>\n\n        <div class=\"chat-body\">\n          <div class=\"thread\" id=\"thread\" aria-live=\"polite\"></div>\n\n          <div class=\"waiting-state\" id=\"waiting-state\">\n            <div class=\"wait-orb\"><span></span><span></span><b>?</b></div>\n            <p class=\"wait-title\">Looking for someone…</p>\n            <p class=\"wait-sub\">You'll be connected the moment a stranger arrives.</p>\n          </div>\n        </div>\n\n        <div class=\"typing is-hidden\" id=\"typing\">\n          <span class=\"dot\"></span><span class=\"dot\"></span><span class=\"dot\"></span>\n        </div>\n\n        <p class=\"notice\" id=\"notice\">Chats may be reviewed to keep the site safe.</p>\n\n        <form class=\"composer\" id=\"composer\" autocomplete=\"off\">\n          <input\n            id=\"input\"\n            class=\"input\"\n            type=\"text\"\n            placeholder=\"Say hi…\"\n            maxlength=\"2000\"\n            autocomplete=\"off\"\n            autocapitalize=\"sentences\"\n            enterkeyhint=\"send\"\n            disabled\n          />\n          <button class=\"send\" id=\"send-btn\" type=\"submit\" aria-label=\"Send message\" disabled>\n            <svg viewBox=\"0 0 24 24\" width=\"20\" height=\"20\" aria-hidden=\"true\">\n              <path d=\"M4 12l16-8-6 16-2.5-6.5L4 12z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linejoin=\"round\" />\n            </svg>\n          </button>\n        </form>\n      </section>\n    </div>\n\n    <div class=\"toast is-hidden\" id=\"toast\"></div>\n\n    <script src=\"/app.js\"></script>\n  </body>\n</html>\n","/styles.css":":root {\n  --bg: #000000;\n  --bg-2: #050506;\n  --surface: #101014;\n  --surface-2: #17171c;\n  --line: rgba(255, 255, 255, 0.09);\n  --text: #eef1f7;\n  --muted: #8d93a6;\n  --accent: #7c5cff;\n  --accent-2: #2ad8c4;\n  --mine: linear-gradient(135deg, #6d4dff, #4b7bff);\n  --radius: 18px;\n  --safe-b: env(safe-area-inset-bottom, 0px);\n}\n\n* {\n  box-sizing: border-box;\n  -webkit-tap-highlight-color: transparent;\n}\n\nhtml,\nbody {\n  margin: 0;\n  height: 100%;\n}\n\nbody {\n  background: var(--bg);\n  color: var(--text);\n  font: 16px/1.5 -apple-system, BlinkMacSystemFont, \"Segoe UI\", Inter, Roboto, \"Helvetica Neue\", Arial, sans-serif;\n  -webkit-font-smoothing: antialiased;\n  overflow: hidden;\n}\n\n.app {\n  position: relative;\n  height: 100dvh;\n  max-width: 560px;\n  margin: 0 auto;\n  display: flex;\n  flex-direction: column;\n  overflow: hidden;\n  background:\n    radial-gradient(110% 60% at 50% -8%, rgba(124, 92, 255, 0.16), transparent 62%),\n    radial-gradient(80% 50% at 100% 112%, rgba(42, 216, 196, 0.08), transparent 60%),\n    #000;\n}\n\n.screen {\n  display: flex;\n  flex-direction: column;\n  flex: 1;\n  min-height: 0;\n}\n\n.is-hidden {\n  display: none !important;\n}\n\n/* ---------------------------------------------------------------- landing */\n\n.landing {\n  padding: calc(14px + env(safe-area-inset-top, 0px)) 20px calc(16px + var(--safe-b));\n  justify-content: space-between;\n  overflow-y: auto;\n}\n\n.topbar {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 12px;\n}\n\n.brand {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  font-weight: 650;\n  letter-spacing: -0.02em;\n}\n\n.brand-dot {\n  width: 10px;\n  height: 10px;\n  border-radius: 50%;\n  background: linear-gradient(135deg, var(--accent), var(--accent-2));\n  box-shadow: 0 0 14px rgba(124, 92, 255, 0.8);\n}\n\n.brand-name {\n  font-size: 17px;\n}\n\n.pill {\n  display: inline-flex;\n  align-items: center;\n  gap: 7px;\n  padding: 6px 11px;\n  border: 1px solid var(--line);\n  border-radius: 999px;\n  background: rgba(255, 255, 255, 0.03);\n  color: var(--muted);\n  font-size: 12.5px;\n  font-weight: 500;\n}\n\n.pill-dot {\n  width: 6px;\n  height: 6px;\n  border-radius: 50%;\n  background: #38d39f;\n  box-shadow: 0 0 8px #38d39f;\n}\n\n.hero {\n  display: flex;\n  flex-direction: column;\n  align-items: center;\n  text-align: center;\n  padding: 22px 0 8px;\n  margin: auto 0;\n}\n\n.orb {\n  position: relative;\n  width: 132px;\n  height: 132px;\n  display: grid;\n  place-items: center;\n  margin-bottom: 26px;\n}\n\n.orb-ring,\n.orb-ring-2 {\n  position: absolute;\n  inset: 0;\n  border-radius: 50%;\n  border: 1px solid rgba(124, 92, 255, 0.5);\n  animation: pulse 3.4s ease-out infinite;\n}\n\n.orb-ring-2 {\n  animation-delay: 1.7s;\n  border-color: rgba(42, 216, 196, 0.45);\n}\n\n.orb-core {\n  width: 74px;\n  height: 74px;\n  border-radius: 50%;\n  display: grid;\n  place-items: center;\n  font-size: 30px;\n  font-weight: 700;\n  color: #fff;\n  background: linear-gradient(135deg, var(--accent), var(--accent-2));\n  box-shadow: 0 18px 44px rgba(124, 92, 255, 0.35);\n}\n\n@keyframes pulse {\n  0% {\n    transform: scale(0.62);\n    opacity: 0.85;\n  }\n  80%,\n  100% {\n    transform: scale(1.12);\n    opacity: 0;\n  }\n}\n\nh1 {\n  margin: 0;\n  font-size: clamp(34px, 10vw, 44px);\n  line-height: 1.06;\n  letter-spacing: -0.035em;\n  font-weight: 700;\n}\n\n.grad {\n  background: linear-gradient(100deg, #a48cff, var(--accent-2));\n  -webkit-background-clip: text;\n  background-clip: text;\n  color: transparent;\n}\n\n.sub {\n  margin: 16px 0 0;\n  max-width: 34ch;\n  color: var(--muted);\n  font-size: 15.5px;\n}\n\n.btn {\n  font: inherit;\n  border: 0;\n  cursor: pointer;\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  gap: 9px;\n  border-radius: 14px;\n  transition: transform 0.12s ease, filter 0.12s ease, background 0.15s ease;\n}\n\n.btn:active {\n  transform: scale(0.975);\n}\n\n.btn-primary {\n  margin-top: 30px;\n  width: 100%;\n  max-width: 340px;\n  padding: 17px 22px;\n  font-size: 17px;\n  font-weight: 650;\n  color: #fff;\n  background: linear-gradient(135deg, #6d4dff, #3f7bff 60%, #2ad8c4 130%);\n  box-shadow: 0 14px 34px rgba(109, 77, 255, 0.38);\n}\n\n.btn-primary:hover {\n  filter: brightness(1.06);\n}\n\n.btn-primary[disabled] {\n  opacity: 0.65;\n  cursor: default;\n  box-shadow: none;\n}\n\n.facts {\n  list-style: none;\n  margin: 26px 0 0;\n  padding: 0;\n  display: grid;\n  gap: 10px;\n  justify-items: start;\n  color: var(--muted);\n  font-size: 14px;\n}\n\n.tick {\n  display: inline-grid;\n  place-items: center;\n  width: 18px;\n  height: 18px;\n  margin-right: 9px;\n  border-radius: 50%;\n  background: rgba(56, 211, 159, 0.14);\n  color: #38d39f;\n  font-size: 11px;\n  vertical-align: 1px;\n}\n\n.landing-foot {\n  padding-top: 18px;\n  border-top: 1px solid var(--line);\n}\n\n.tiny {\n  margin: 0;\n  color: #626879;\n  font-size: 11.5px;\n  text-align: center;\n}\n\n/* ---------------------------------------------------------------- chat */\n\n.chat {\n  padding: calc(10px + env(safe-area-inset-top, 0px)) 0 0;\n}\n\n.chat-head {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  padding: 8px 14px 12px 8px;\n  border-bottom: 1px solid var(--line);\n  background: rgba(0, 0, 0, 0.78);\n  backdrop-filter: blur(14px);\n}\n\n.peer {\n  display: flex;\n  align-items: center;\n  gap: 11px;\n  min-width: 0;\n  flex: 1;\n}\n\n.peer-avatar {\n  flex: none;\n  width: 40px;\n  height: 40px;\n  border-radius: 50%;\n  display: grid;\n  place-items: center;\n  font-weight: 700;\n  font-size: 15px;\n  color: #fff;\n  background: linear-gradient(135deg, #3a4260, #22283a);\n  border: 1px solid rgba(255, 255, 255, 0.1);\n}\n\n.peer-meta {\n  display: flex;\n  flex-direction: column;\n  min-width: 0;\n}\n\n.peer-name {\n  font-weight: 600;\n  font-size: 15.5px;\n  letter-spacing: -0.01em;\n}\n\n.peer-status {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  color: var(--muted);\n  font-size: 12.5px;\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n}\n\n.status-dot {\n  width: 6px;\n  height: 6px;\n  border-radius: 50%;\n  background: #f0b429;\n  flex: none;\n}\n\n.peer-status.is-live .status-dot {\n  background: #38d39f;\n  box-shadow: 0 0 8px #38d39f;\n}\n\n.head-actions {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  flex: none;\n}\n\n.btn-ghost {\n  width: 38px;\n  height: 38px;\n  border-radius: 11px;\n  background: transparent;\n  color: var(--muted);\n}\n\n.btn-ghost:hover {\n  background: rgba(255, 255, 255, 0.05);\n  color: var(--text);\n}\n\n.btn-next {\n  padding: 10px 15px;\n  border-radius: 11px;\n  font-size: 14px;\n  font-weight: 600;\n  color: var(--text);\n  background: var(--surface-2);\n  border: 1px solid var(--line);\n}\n\n.btn-next:hover {\n  background: #232a3d;\n}\n\n.chat-body {\n  position: relative;\n  flex: 1;\n  min-height: 0;\n  display: flex;\n  flex-direction: column;\n}\n\n.waiting-state {\n  position: absolute;\n  inset: 0;\n  display: grid;\n  place-content: center;\n  justify-items: center;\n  text-align: center;\n  padding: 0 34px;\n}\n\n.wait-orb {\n  position: relative;\n  width: 96px;\n  height: 96px;\n  display: grid;\n  place-items: center;\n  margin-bottom: 22px;\n}\n\n.wait-orb b {\n  position: relative;\n  z-index: 2;\n  width: 52px;\n  height: 52px;\n  border-radius: 50%;\n  display: grid;\n  place-items: center;\n  font-size: 20px;\n  font-weight: 700;\n  color: #fff;\n  background: linear-gradient(135deg, var(--accent), #4b7bff);\n  box-shadow: 0 14px 34px rgba(109, 77, 255, 0.4);\n}\n\n.wait-orb span {\n  position: absolute;\n  inset: 0;\n  border-radius: 50%;\n  border: 1px solid rgba(124, 92, 255, 0.55);\n  animation: pulse 2.6s ease-out infinite;\n}\n\n.wait-orb span:nth-child(2) {\n  animation-delay: 1.3s;\n}\n\n.wait-title {\n  margin: 0;\n  font-size: 17px;\n  font-weight: 600;\n  letter-spacing: -0.01em;\n}\n\n.wait-sub {\n  margin: 7px 0 0;\n  max-width: 26ch;\n  color: var(--muted);\n  font-size: 13px;\n}\n\n.thread::before {\n  content: '';\n  margin-top: auto;\n}\n\n.thread {\n  flex: 1;\n  min-height: 0;\n  overflow-y: auto;\n  overscroll-behavior: contain;\n  padding: 18px 16px 8px;\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  scrollbar-width: thin;\n}\n\n.sys {\n  align-self: center;\n  margin: 6px 0;\n  padding: 6px 12px;\n  border-radius: 999px;\n  background: rgba(255, 255, 255, 0.045);\n  border: 1px solid var(--line);\n  color: var(--muted);\n  font-size: 11.5px;\n  text-align: center;\n  max-width: 92%;\n}\n\n.bubble {\n  max-width: 78%;\n  padding: 10px 14px;\n  border-radius: 18px;\n  font-size: 15.5px;\n  line-height: 1.42;\n  word-wrap: break-word;\n  overflow-wrap: anywhere;\n  animation: pop 0.16s ease-out;\n}\n\n@keyframes pop {\n  from {\n    opacity: 0;\n    transform: translateY(6px) scale(0.985);\n  }\n}\n\n.bubble.them {\n  align-self: flex-start;\n  background: var(--surface);\n  border: 1px solid var(--line);\n  border-bottom-left-radius: 6px;\n}\n\n.bubble.me {\n  align-self: flex-end;\n  background: var(--mine);\n  color: #fff;\n  border-bottom-right-radius: 6px;\n  box-shadow: 0 8px 22px rgba(80, 90, 255, 0.22);\n}\n\n.typing {\n  display: flex;\n  align-items: center;\n  gap: 5px;\n  padding: 0 22px 6px;\n}\n\n.typing .dot {\n  width: 6px;\n  height: 6px;\n  border-radius: 50%;\n  background: var(--muted);\n  animation: bounce 1.1s infinite ease-in-out;\n}\n\n.typing .dot:nth-child(2) {\n  animation-delay: 0.15s;\n}\n\n.typing .dot:nth-child(3) {\n  animation-delay: 0.3s;\n}\n\n@keyframes bounce {\n  0%,\n  60%,\n  100% {\n    transform: translateY(0);\n    opacity: 0.45;\n  }\n  30% {\n    transform: translateY(-4px);\n    opacity: 1;\n  }\n}\n\n.composer {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  padding: 10px 12px calc(10px + var(--safe-b));\n  border-top: 1px solid var(--line);\n  background: rgba(0, 0, 0, 0.92);\n  backdrop-filter: blur(14px);\n}\n\n.input {\n  flex: 1;\n  min-width: 0;\n  padding: 13px 16px;\n  border-radius: 999px;\n  border: 1px solid var(--line);\n  background: var(--surface);\n  color: var(--text);\n  font: inherit;\n  font-size: 15.5px;\n  outline: none;\n}\n\n.input::placeholder {\n  color: #5f6577;\n}\n\n.input:focus {\n  border-color: rgba(124, 92, 255, 0.6);\n  box-shadow: 0 0 0 3px rgba(124, 92, 255, 0.14);\n}\n\n.input[disabled] {\n  opacity: 0.55;\n}\n\n.send {\n  flex: none;\n  width: 44px;\n  height: 44px;\n  border-radius: 50%;\n  border: 0;\n  cursor: pointer;\n  display: grid;\n  place-items: center;\n  color: #fff;\n  background: linear-gradient(135deg, #6d4dff, #3f7bff);\n  transition: transform 0.12s ease, opacity 0.15s ease;\n}\n\n.send:active {\n  transform: scale(0.94);\n}\n\n.send[disabled] {\n  opacity: 0.4;\n  cursor: default;\n}\n\n/* ---------------------------------------------------------------- toast */\n\n.toast {\n  position: fixed;\n  left: 50%;\n  bottom: calc(96px + var(--safe-b));\n  transform: translateX(-50%);\n  padding: 9px 16px;\n  border-radius: 999px;\n  background: rgba(28, 32, 44, 0.96);\n  border: 1px solid var(--line);\n  color: var(--text);\n  font-size: 13px;\n  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);\n  z-index: 20;\n}\n\n@media (min-width: 561px) {\n  body {\n    background: #05060a;\n  }\n  .app {\n    border-left: 1px solid var(--line);\n    border-right: 1px solid var(--line);\n  }\n  body {\n    background: #000;\n  }\n}\n\n/* ---------------------------------------------------------------- ambience */\n\n.glow {\n  position: absolute;\n  border-radius: 50%;\n  filter: blur(70px);\n  pointer-events: none;\n  z-index: 0;\n}\n\n.glow-1 {\n  width: 340px;\n  height: 340px;\n  top: -140px;\n  left: -80px;\n  background: rgba(124, 92, 255, 0.3);\n  animation: drift 18s ease-in-out infinite alternate;\n}\n\n.glow-2 {\n  width: 300px;\n  height: 300px;\n  bottom: -120px;\n  right: -90px;\n  background: rgba(42, 216, 196, 0.18);\n  animation: drift 22s ease-in-out infinite alternate-reverse;\n}\n\n@keyframes drift {\n  from {\n    transform: translate3d(0, 0, 0) scale(1);\n  }\n  to {\n    transform: translate3d(26px, 30px, 0) scale(1.12);\n  }\n}\n\n.landing,\n.chat {\n  position: relative;\n  z-index: 1;\n}\n\n/* quiet review notice, low in the chat */\n.notice {\n  margin: 0;\n  padding: 0 16px 2px;\n  text-align: center;\n  color: #565c6d;\n  font-size: 10.5px;\n  letter-spacing: 0.01em;\n}\n","/app.js":"/* Client for the anonymous stranger chat prototype.\n * Vanilla JS, no build step, no CDN. Talks to the server over SSE + fetch. */\n(() => {\n  'use strict';\n\n  const $ = (id) => document.getElementById(id);\n  const landing = $('landing');\n  const chat = $('chat');\n  const startBtn = $('start-btn');\n  const nextBtn = $('next-btn');\n  const leaveBtn = $('leave-btn');\n  const thread = $('thread');\n  const waitingState = $('waiting-state');\n  const input = $('input');\n  const composer = $('composer');\n  const sendBtn = $('send-btn');\n  const typingEl = $('typing');\n  const peerStatus = $('peer-status');\n  const peerStatusText = $('peer-status-text');\n  const onlineCount = $('online-count');\n  const toastEl = $('toast');\n\n  let sessionId = null;\n  let es = null;\n  let paired = false;\n  let typingTimer = null;\n  let lastTypingSent = 0;\n  let toastTimer = null;\n  let readyResolve = null;\n\n  // ------------------------------------------------------------ helpers\n\n  function toast(text, ms = 2200) {\n    toastEl.textContent = text;\n    toastEl.classList.remove('is-hidden');\n    clearTimeout(toastTimer);\n    toastTimer = setTimeout(() => toastEl.classList.add('is-hidden'), ms);\n  }\n\n  function scrollDown() {\n    thread.scrollTop = thread.scrollHeight;\n  }\n\n  function clearWaitingLines() {\n    for (const n of [...thread.querySelectorAll('.sys')]) {\n      if (n.textContent.startsWith('Looking for')) n.remove();\n    }\n  }\n\n  function addSystem(text) {\n    const el = document.createElement('div');\n    el.className = 'sys';\n    el.textContent = text;\n    thread.appendChild(el);\n    scrollDown();\n  }\n\n  function addBubble(text, who) {\n    const el = document.createElement('div');\n    el.className = 'bubble ' + who;\n    el.textContent = text;\n    thread.appendChild(el);\n    scrollDown();\n    return el;\n  }\n\n  function showWaiting(on) {\n    waitingState.classList.toggle('is-hidden', !on);\n    thread.classList.toggle('is-hidden', on);\n  }\n\n  function setComposerEnabled(on) {\n    input.disabled = !on;\n    sendBtn.disabled = !on;\n    if (on) input.focus();\n  }\n\n  function setStatus(text, live) {\n    peerStatusText.textContent = text;\n    peerStatus.classList.toggle('is-live', !!live);\n  }\n\n  async function post(path, body) {\n    const res = await fetch(path, {\n      method: 'POST',\n      headers: { 'content-type': 'application/json' },\n      body: JSON.stringify(body),\n    });\n    if (!res.ok) {\n      const err = await res.json().catch(() => ({}));\n      throw new Error(err.error || 'request failed');\n    }\n    return res.json();\n  }\n\n  // ------------------------------------------------------------ transport\n\n  async function ensureSession() {\n    if (sessionId) return sessionId;\n    let tz = '';\n    try {\n      tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';\n    } catch {\n      /* older browsers */\n    }\n    const { id } = await post('/api/session', { tz, lang: navigator.language || '' });\n    sessionId = id;\n    return id;\n  }\n\n  function openStream() {\n    if (es) es.close();\n    es = new EventSource('/api/stream?id=' + encodeURIComponent(sessionId));\n    const ready = new Promise((resolve) => (readyResolve = resolve));\n\n    es.addEventListener('ready', (e) => {\n      const d = JSON.parse(e.data);\n      onlineCount.textContent = String(d.waiting || 0);\n      if (readyResolve) readyResolve();\n    });\n\n    es.addEventListener('waiting', (e) => {\n      const d = JSON.parse(e.data);\n      paired = false;\n      typingEl.classList.add('is-hidden');\n      setStatus('looking for someone…', false);\n      setComposerEnabled(false);\n      showWaiting(true);\n      onlineCount.textContent = String(d.waiting || 0);\n    });\n\n    // The only thing either side ever learns about the other: their country.\n    es.addEventListener('paired', (e) => {\n      const d = JSON.parse(e.data);\n      const c = d.country || {};\n      const where = c.name || 'somewhere';\n      paired = true;\n      typingEl.classList.add('is-hidden');\n      setStatus(`${where} · connected`, true);\n      setComposerEnabled(true);\n      showWaiting(false);\n      clearWaitingLines();\n      addSystem(`Connected · ${where}`);\n    });\n\n    es.addEventListener('message', (e) => {\n      const d = JSON.parse(e.data);\n      typingEl.classList.add('is-hidden');\n      addBubble(d.text, 'them');\n    });\n\n    es.addEventListener('typing', () => {\n      if (!paired) return;\n      typingEl.classList.remove('is-hidden');\n      scrollDown();\n      clearTimeout(typingTimer);\n      typingTimer = setTimeout(() => typingEl.classList.add('is-hidden'), 2600);\n    });\n\n    es.addEventListener('partner_left', () => {\n      paired = false;\n      typingEl.classList.add('is-hidden');\n      setComposerEnabled(false);\n      setStatus('stranger left · tap Next', false);\n      showWaiting(false);\n      addSystem('Stranger disconnected.');\n    });\n\n    es.onerror = () => {\n      if (paired) setStatus('reconnecting…', false);\n    };\n\n    return ready;\n  }\n\n  // ------------------------------------------------------------ actions\n\n  async function start() {\n    startBtn.disabled = true;\n    startBtn.querySelector('span').textContent = 'Looking for someone…';\n    try {\n      await ensureSession();\n      const streamReady = es ? Promise.resolve() : openStream();\n\n      landing.classList.add('is-hidden');\n      chat.classList.remove('is-hidden');\n      thread.innerHTML = '';\n      setStatus('looking for someone…', false);\n      setComposerEnabled(false);\n      showWaiting(true);\n      await streamReady;\n      await post('/api/join', { id: sessionId });\n    } catch (err) {\n      startBtn.disabled = false;\n      startBtn.querySelector('span').textContent = 'Start chatting';\n      toast('Could not connect. Is the server running?');\n      console.error(err);\n    }\n  }\n\n  async function next() {\n    if (!sessionId) return;\n    paired = false;\n    setComposerEnabled(false);\n    typingEl.classList.add('is-hidden');\n    thread.innerHTML = '';\n    setStatus('looking for someone…', false);\n    showWaiting(true);\n    try {\n      await post('/api/next', { id: sessionId });\n    } catch {\n      toast('Connection lost');\n    }\n  }\n\n  async function leave() {\n    if (sessionId) {\n      try {\n        await post('/api/leave', { id: sessionId });\n      } catch {\n        /* ignore */\n      }\n      if (es) {\n        es.close();\n        es = null;\n      }\n      sessionId = null;\n    }\n    paired = false;\n    chat.classList.add('is-hidden');\n    landing.classList.remove('is-hidden');\n    startBtn.disabled = false;\n    startBtn.querySelector('span').textContent = 'Start chatting';\n    thread.innerHTML = '';\n  }\n\n  // ------------------------------------------------------------ events\n\n  startBtn.addEventListener('click', start);\n  nextBtn.addEventListener('click', next);\n  leaveBtn.addEventListener('click', leave);\n\n  composer.addEventListener('submit', async (e) => {\n    e.preventDefault();\n    const text = input.value.trim();\n    if (!text || !paired) return;\n    input.value = '';\n    addBubble(text, 'me');\n    try {\n      await post('/api/message', { id: sessionId, text });\n    } catch {\n      toast('Message not sent');\n    }\n  });\n\n  input.addEventListener('input', () => {\n    if (!paired || !sessionId) return;\n    const now = Date.now();\n    if (now - lastTypingSent < 1200) return;\n    lastTypingSent = now;\n    post('/api/typing', { id: sessionId }).catch(() => {});\n  });\n\n  // The landing page shows how many people are on the site right now.\n  async function refreshOnline() {\n    try {\n      const r = await fetch('/healthz');\n      const d = await r.json();\n      onlineCount.textContent = String(d.online ?? 0);\n    } catch {\n      /* server asleep; leave the last number */\n    }\n  }\n  refreshOnline();\n  setInterval(refreshOnline, 15000);\n\n  if (window.visualViewport) {\n    window.visualViewport.addEventListener('resize', scrollDown);\n  }\n})();\n","/owner.html":"<!doctype html>\n<html lang=\"en\">\n  <head>\n    <meta charset=\"utf-8\" />\n    <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\" />\n    <meta name=\"robots\" content=\"noindex, nofollow\" />\n    <meta name=\"theme-color\" content=\"#07080c\" />\n    <title>Owner · Stranger</title>\n    <link rel=\"icon\" href=\"/favicon.svg\" type=\"image/svg+xml\" />\n    <link rel=\"stylesheet\" href=\"/styles.css\" />\n    <link rel=\"stylesheet\" href=\"/owner.css\" />\n  </head>\n  <body class=\"owner-body\">\n    <!-- ---------------- lock screen ---------------- -->\n    <section class=\"lock\" id=\"lock\">\n      <form class=\"lock-card\" id=\"lock-form\" autocomplete=\"off\">\n        <div class=\"lock-mark\">\n          <span class=\"brand-dot\"></span>\n        </div>\n        <h2>Owner access</h2>\n        <p class=\"lock-sub\">Enter your owner key. It was printed in the server console on first start and saved to <code>.admin-key</code>.</p>\n        <input id=\"key\" class=\"input\" type=\"password\" placeholder=\"Owner key\" autocomplete=\"current-password\" spellcheck=\"false\" />\n        <button class=\"btn btn-primary lock-btn\" id=\"unlock-btn\" type=\"submit\">Unlock</button>\n        <p class=\"lock-err is-hidden\" id=\"lock-err\">Wrong key.</p>\n      </form>\n    </section>\n\n    <!-- ---------------- dashboard ---------------- -->\n    <section class=\"dash is-hidden\" id=\"dash\">\n      <header class=\"dash-head\">\n        <div class=\"brand\">\n          <span class=\"brand-dot\"></span>\n          <span class=\"brand-name\">stranger</span>\n          <span class=\"dash-tag\">owner</span>\n        </div>\n        <div class=\"dash-stats\">\n          <span class=\"stat\"><b id=\"stat-pairs\">0</b> live chats</span>\n          <span class=\"stat\"><b id=\"stat-waiting\">0</b> waiting</span>\n          <span class=\"stat\"><b id=\"stat-msgs\">0</b> messages</span>\n        </div>\n        <div class=\"dash-actions\">\n          <span class=\"live-pill\"><span class=\"pill-dot\"></span>live</span>\n          <button class=\"btn btn-next\" id=\"logout-btn\">Lock</button>\n        </div>\n      </header>\n\n      <main class=\"dash-main\">\n        <aside class=\"pairs\">\n          <h3 class=\"col-title\">Conversations</h3>\n          <div class=\"pair-list\" id=\"pair-list\">\n            <p class=\"empty\" id=\"pairs-empty\">Nobody is chatting right now.</p>\n          </div>\n        </aside>\n\n        <section class=\"viewer\">\n          <div class=\"viewer-head\">\n            <div>\n              <span class=\"viewer-title\" id=\"viewer-title\">Select a conversation</span>\n              <span class=\"viewer-sub\" id=\"viewer-sub\">Live messages appear here as they are sent.</span>\n            </div>\n            <span class=\"viewer-meta\" id=\"viewer-meta\"></span>\n          </div>\n          <div class=\"transcript\" id=\"transcript\">\n            <p class=\"empty\">Pick a conversation on the left.</p>\n          </div>\n        </section>\n      </main>\n\n      <footer class=\"dash-foot\">\n        <span>Messages are relayed in memory only and dropped when a chat ends. Users see a notice that chats may be reviewed.</span>\n      </footer>\n    </section>\n\n    <script src=\"/owner.js\"></script>\n  </body>\n</html>\n","/owner.js":"/* Owner dashboard client. Nothing here runs without a valid owner cookie. */\n(() => {\n  'use strict';\n\n  const $ = (id) => document.getElementById(id);\n  const lock = $('lock');\n  const dash = $('dash');\n  const lockForm = $('lock-form');\n  const keyInput = $('key');\n  const lockErr = $('lock-err');\n  const pairList = $('pair-list');\n  const pairsEmpty = $('pairs-empty');\n  const transcript = $('transcript');\n  const viewerTitle = $('viewer-title');\n  const viewerSub = $('viewer-sub');\n  const viewerMeta = $('viewer-meta');\n\n  let es = null;\n  let pairs = [];\n  let selected = null;\n  const seen = new Set(); // convId:index to dedupe\n\n  const el = (tag, cls, text) => {\n    const n = document.createElement(tag);\n    if (cls) n.className = cls;\n    if (text !== undefined) n.textContent = text;\n    return n;\n  };\n\n  const ago = (ts) => {\n    const s = Math.max(0, Math.round((Date.now() - ts) / 1000));\n    if (s < 60) return s + 's';\n    if (s < 3600) return Math.floor(s / 60) + 'm ' + (s % 60) + 's';\n    return Math.floor(s / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm';\n  };\n\n  // ------------------------------------------------------------ lock\n\n  async function unlock(key) {\n    const res = await fetch('/api/owner/login', {\n      method: 'POST',\n      headers: { 'content-type': 'application/json' },\n      body: JSON.stringify({ key }),\n    });\n    if (!res.ok) throw new Error('bad key');\n    lock.classList.add('is-hidden');\n    dash.classList.remove('is-hidden');\n    connect();\n  }\n\n  lockForm.addEventListener('submit', async (e) => {\n    e.preventDefault();\n    lockErr.classList.add('is-hidden');\n    try {\n      await unlock(keyInput.value.trim());\n    } catch {\n      lockErr.classList.remove('is-hidden');\n      keyInput.select();\n    }\n  });\n\n  $('logout-btn').addEventListener('click', async () => {\n    await fetch('/api/owner/logout', { method: 'POST' }).catch(() => {});\n    location.reload();\n  });\n\n  // ------------------------------------------------------------ live feed\n\n  function connect(convId) {\n    if (es) es.close();\n    es = new EventSource('/api/owner/stream' + (convId ? '?conv=' + encodeURIComponent(convId) : ''));\n\n    es.addEventListener('pairs', (e) => {\n      const d = JSON.parse(e.data);\n      pairs = d.pairs || [];\n      $('stat-waiting').textContent = String(d.waiting || 0);\n      renderPairs();\n    });\n\n    es.addEventListener('history', (e) => {\n      const d = JSON.parse(e.data);\n      if (d.convId !== selected) return;\n      transcript.innerHTML = '';\n      seen.clear();\n      d.messages.forEach((m, i) => appendMessage(d.convId, i, m));\n      if (!d.messages.length) transcript.appendChild(el('p', 'empty', 'No messages yet.'));\n    });\n\n    es.addEventListener('message', (e) => {\n      const d = JSON.parse(e.data);\n      if (d.convId !== selected) return;\n      const blank = transcript.querySelector('.empty');\n      if (blank) blank.remove();\n      appendMessage(d.convId, d.at + '-' + d.text.length, { from: d.from, text: d.text, at: d.at, country: d.country });\n    });\n\n    es.onerror = () => {\n      // EventSource reconnects; if the cookie expired we land back on the lock screen.\n      fetch('/api/owner/state')\n        .then((r) => {\n          if (r.status === 401) {\n            dash.classList.add('is-hidden');\n            lock.classList.remove('is-hidden');\n          }\n        })\n        .catch(() => {});\n    };\n  }\n\n  function appendMessage(convId, key, m) {\n    const pair = pairs.find((p) => p.id === convId);\n    const side = pair && pair.a && m.from === pair.a.id ? 'a' : 'b';\n    const who = (pair && pair[side] ? pair[side].country : m.country || '') || 'stranger';\n    const node = el('div', 'msg side-' + side);\n    node.appendChild(el('span', 'msg-who', who));\n    node.appendChild(document.createTextNode(m.text));\n    transcript.appendChild(node);\n    transcript.scrollTop = transcript.scrollHeight;\n  }\n\n  // ------------------------------------------------------------ pairs list\n\n  function renderPairs() {\n    $('stat-pairs').textContent = String(pairs.length);\n    $('stat-msgs').textContent = String(pairs.reduce((n, p) => n + p.count, 0));\n\n    if (!pairs.length) {\n      pairList.innerHTML = '';\n      pairList.appendChild(el('p', 'empty', 'Nobody is chatting right now.'));\n      return;\n    }\n    const blank = pairList.querySelector('.empty');\n    if (blank) blank.remove();\n\n    for (const p of pairs) {\n      let card = pairList.querySelector(`[data-conv=\"${p.id}\"]`);\n      if (!card) {\n        card = el('button', 'pair');\n        card.dataset.conv = p.id;\n        card.addEventListener('click', () => select(p.id));\n        pairList.appendChild(card);\n      }\n      card.classList.toggle('is-active', p.id === selected);\n      card.innerHTML = '';\n      const top = el('div', 'pair-top');\n      const names = el('span', 'pair-countries');\n      names.textContent = p.a.country;\n      names.appendChild(el('span', 'pair-arrow', ' ↔ '));\n      names.appendChild(document.createTextNode(p.b.country));\n      top.appendChild(names);\n      top.appendChild(el('span', 'pair-badge', String(p.count)));\n      card.appendChild(top);\n      if (p.last) card.appendChild(el('p', 'pair-last', p.last.text));\n      card.appendChild(el('p', 'pair-time', 'started ' + ago(p.startedAt) + ' ago'));\n    }\n\n    // drop cards for conversations that ended\n    for (const card of [...pairList.querySelectorAll('.pair')]) {\n      if (!pairs.some((p) => p.id === card.dataset.conv)) {\n        card.remove();\n        if (card.dataset.conv === selected) clearViewer();\n      }\n    }\n\n    if (selected) {\n      const p = pairs.find((x) => x.id === selected);\n      if (p) {\n        viewerTitle.textContent = `${p.a.country}  ↔  ${p.b.country}`;\n        viewerSub.textContent = `Live · started ${ago(p.startedAt)} ago`;\n        viewerMeta.textContent = `${p.count} messages`;\n      }\n    }\n  }\n\n  function clearViewer() {\n    selected = null;\n    transcript.innerHTML = '';\n    transcript.appendChild(el('p', 'empty', 'That conversation ended.'));\n    viewerTitle.textContent = 'Select a conversation';\n    viewerSub.textContent = 'Live messages appear here as they are sent.';\n    viewerMeta.textContent = '';\n  }\n\n  function select(convId) {\n    selected = convId;\n    seen.clear();\n    transcript.innerHTML = '';\n    transcript.appendChild(el('p', 'empty', 'Connecting…'));\n    for (const card of pairList.querySelectorAll('.pair')) {\n      card.classList.toggle('is-active', card.dataset.conv === convId);\n    }\n    const p = pairs.find((x) => x.id === convId);\n    if (p) {\n      viewerTitle.textContent = `${p.a.country}  ↔  ${p.b.country}`;\n      viewerSub.textContent = `Live · started ${ago(p.startedAt)} ago`;\n    }\n    // reconnect the stream scoped to this conversation to pull its history\n    connect(convId);\n  }\n\n  // Refresh \"started Ns ago\" labels without re-rendering everything.\n  setInterval(() => {\n    if (!dash.classList.contains('is-hidden')) renderPairs();\n  }, 5000);\n\n  // If a cookie is already valid, skip the lock screen.\n  fetch('/api/owner/state')\n    .then((r) => {\n      if (r.ok) {\n        lock.classList.add('is-hidden');\n        dash.classList.remove('is-hidden');\n        connect();\n      }\n    })\n    .catch(() => {});\n})();\n","/owner.css":"/* Owner dashboard — desktop-first, dark, matches the visitor UI. */\nbody.owner-body {\n  overflow: auto;\n  background: #000;\n}\n\n/* ---------------------------------------------------------------- lock */\n\n.lock {\n  min-height: 100dvh;\n  display: grid;\n  place-items: center;\n  padding: 24px;\n  background:\n    radial-gradient(80% 60% at 50% 0%, rgba(124, 92, 255, 0.18), transparent 60%),\n    radial-gradient(60% 50% at 100% 100%, rgba(42, 216, 196, 0.08), transparent 60%),\n    #000;\n}\n\n.lock-card {\n  width: 100%;\n  max-width: 380px;\n  padding: 30px 26px 26px;\n  border-radius: 22px;\n  border: 1px solid var(--line);\n  background: rgba(14, 14, 17, 0.92);\n  backdrop-filter: blur(18px);\n  box-shadow: 0 30px 80px rgba(0, 0, 0, 0.55);\n  text-align: center;\n}\n\n.lock-mark {\n  display: grid;\n  place-items: center;\n  margin: 0 auto 16px;\n  width: 46px;\n  height: 46px;\n  border-radius: 14px;\n  border: 1px solid var(--line);\n  background: rgba(124, 92, 255, 0.12);\n}\n\n.lock-mark .brand-dot {\n  width: 12px;\n  height: 12px;\n}\n\n.lock h2 {\n  margin: 0;\n  font-size: 21px;\n  letter-spacing: -0.02em;\n}\n\n.lock-sub {\n  margin: 9px 0 20px;\n  color: var(--muted);\n  font-size: 13px;\n  line-height: 1.5;\n}\n\n.lock-sub code {\n  font-size: 12px;\n  color: #b9a8ff;\n  background: rgba(124, 92, 255, 0.12);\n  padding: 1px 5px;\n  border-radius: 5px;\n}\n\n.lock-card .input {\n  width: 100%;\n  text-align: center;\n  letter-spacing: 0.12em;\n}\n\n.lock-btn {\n  margin-top: 12px;\n  width: 100%;\n  padding: 14px;\n  font-size: 15px;\n  border-radius: 12px;\n}\n\n.lock-err {\n  margin: 12px 0 0;\n  color: #ff7b7b;\n  font-size: 12.5px;\n}\n\n/* ---------------------------------------------------------------- dash */\n\n.dash {\n  min-height: 100dvh;\n  display: flex;\n  flex-direction: column;\n}\n\n.dash-head {\n  display: flex;\n  align-items: center;\n  gap: 18px;\n  flex-wrap: wrap;\n  padding: 14px 20px;\n  border-bottom: 1px solid var(--line);\n  background: rgba(0, 0, 0, 0.88);\n  backdrop-filter: blur(14px);\n  position: sticky;\n  top: 0;\n  z-index: 5;\n}\n\n.dash-tag {\n  margin-left: 8px;\n  padding: 2px 8px;\n  border-radius: 999px;\n  border: 1px solid rgba(124, 92, 255, 0.45);\n  background: rgba(124, 92, 255, 0.14);\n  color: #b9a8ff;\n  font-size: 10.5px;\n  text-transform: uppercase;\n  letter-spacing: 0.1em;\n  font-weight: 600;\n}\n\n.dash-stats {\n  display: flex;\n  gap: 18px;\n  margin-left: auto;\n  color: var(--muted);\n  font-size: 13px;\n}\n\n.stat b {\n  color: var(--text);\n  font-variant-numeric: tabular-nums;\n}\n\n.dash-actions {\n  display: flex;\n  align-items: center;\n  gap: 10px;\n}\n\n.live-pill {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  padding: 5px 10px;\n  border-radius: 999px;\n  border: 1px solid var(--line);\n  font-size: 11.5px;\n  color: var(--muted);\n}\n\n.dash-main {\n  flex: 1;\n  display: grid;\n  grid-template-columns: 320px 1fr;\n  min-height: 0;\n}\n\n.pairs {\n  border-right: 1px solid var(--line);\n  padding: 16px 12px;\n  overflow-y: auto;\n  max-height: calc(100dvh - 130px);\n}\n\n.col-title {\n  margin: 0 0 12px 6px;\n  font-size: 11px;\n  text-transform: uppercase;\n  letter-spacing: 0.11em;\n  color: #626879;\n  font-weight: 600;\n}\n\n.pair-list {\n  display: grid;\n  gap: 8px;\n}\n\n.pair {\n  padding: 12px 13px;\n  border-radius: 13px;\n  border: 1px solid var(--line);\n  background: var(--surface);\n  cursor: pointer;\n  text-align: left;\n  color: inherit;\n  font: inherit;\n  transition: border-color 0.15s ease, background 0.15s ease;\n}\n\n.pair:hover {\n  background: #15151a;\n}\n\n.pair.is-active {\n  border-color: rgba(124, 92, 255, 0.65);\n  background: #16161c;\n  box-shadow: 0 0 0 3px rgba(124, 92, 255, 0.12);\n}\n\n.pair-top {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  font-size: 14px;\n  font-weight: 600;\n}\n\n.pair-countries {\n  display: flex;\n  align-items: center;\n  gap: 7px;\n  min-width: 0;\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n}\n\n.pair-arrow {\n  color: #4f5567;\n  font-weight: 400;\n}\n\n.pair-badge {\n  flex: none;\n  font-size: 11px;\n  color: var(--muted);\n  background: rgba(255, 255, 255, 0.05);\n  border-radius: 999px;\n  padding: 2px 8px;\n  font-variant-numeric: tabular-nums;\n}\n\n.pair-last {\n  margin: 6px 0 0;\n  color: var(--muted);\n  font-size: 12.5px;\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n}\n\n.pair-time {\n  margin: 6px 0 0;\n  color: #4f5567;\n  font-size: 11px;\n}\n\n.viewer {\n  display: flex;\n  flex-direction: column;\n  min-height: 0;\n  background:\n    radial-gradient(80% 60% at 50% 0%, rgba(124, 92, 255, 0.07), transparent 60%),\n    transparent;\n}\n\n.viewer-head {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 12px;\n  padding: 16px 22px 14px;\n  border-bottom: 1px solid var(--line);\n}\n\n.viewer-title {\n  display: block;\n  font-weight: 600;\n  font-size: 15px;\n}\n\n.viewer-sub {\n  display: block;\n  margin-top: 3px;\n  color: var(--muted);\n  font-size: 12px;\n}\n\n.viewer-meta {\n  color: #626879;\n  font-size: 12px;\n  font-variant-numeric: tabular-nums;\n}\n\n.transcript::before {\n  content: '';\n  margin-top: auto;\n}\n\n.transcript {\n  flex: 1;\n  overflow-y: auto;\n  padding: 20px 22px;\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  max-height: calc(100dvh - 190px);\n}\n\n.msg {\n  max-width: 70%;\n  padding: 9px 13px;\n  border-radius: 15px;\n  font-size: 14.5px;\n  line-height: 1.45;\n  border: 1px solid var(--line);\n  background: var(--surface);\n  overflow-wrap: anywhere;\n}\n\n.msg.side-a {\n  align-self: flex-start;\n  border-bottom-left-radius: 5px;\n}\n\n.msg.side-b {\n  align-self: flex-end;\n  border-bottom-right-radius: 5px;\n  background: #161a28;\n  border-color: rgba(124, 92, 255, 0.35);\n}\n\n.msg-who {\n  display: block;\n  margin-bottom: 3px;\n  font-size: 10.5px;\n  letter-spacing: 0.05em;\n  text-transform: uppercase;\n  color: #6f768c;\n}\n\n.msg-sys {\n  align-self: center;\n  color: #565c6d;\n  font-size: 11.5px;\n  padding: 4px 10px;\n}\n\n.empty {\n  color: #565c6d;\n  font-size: 13px;\n  padding: 8px 6px;\n  margin: 0;\n}\n\n.dash-foot {\n  padding: 10px 20px;\n  border-top: 1px solid var(--line);\n  color: #565c6d;\n  font-size: 11.5px;\n}\n\n@media (max-width: 820px) {\n  .dash-main {\n    grid-template-columns: 1fr;\n  }\n  .pairs {\n    border-right: 0;\n    border-bottom: 1px solid var(--line);\n    max-height: 38dvh;\n  }\n  .transcript {\n    max-height: none;\n    min-height: 40dvh;\n  }\n  .dash-stats {\n    order: 3;\n    margin-left: 0;\n    width: 100%;\n    justify-content: space-between;\n  }\n}\n","/favicon.svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 32 32\">\n  <defs>\n    <linearGradient id=\"g\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\">\n      <stop offset=\"0\" stop-color=\"#7c5cff\" />\n      <stop offset=\"1\" stop-color=\"#2ad8c4\" />\n    </linearGradient>\n  </defs>\n  <rect width=\"32\" height=\"32\" rx=\"9\" fill=\"#0a0b10\" />\n  <circle cx=\"16\" cy=\"16\" r=\"8\" fill=\"none\" stroke=\"url(#g)\" stroke-width=\"3\" />\n  <circle cx=\"16\" cy=\"16\" r=\"2.6\" fill=\"url(#g)\" />\n</svg>\n","/":"<!doctype html>\n<html lang=\"en\">\n  <head>\n    <meta charset=\"utf-8\" />\n    <meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\" />\n    <meta name=\"theme-color\" content=\"#0a0b10\" />\n    <meta name=\"description\" content=\"Two strangers. One chat. Press start and talk to someone new. No account, no name, nothing stored.\" />\n    <title>Stranger — two strangers, one chat</title>\n    <link rel=\"icon\" href=\"/favicon.svg\" type=\"image/svg+xml\" />\n    <link rel=\"stylesheet\" href=\"/styles.css\" />\n  </head>\n  <body>\n    <div class=\"app\">\n      <div class=\"glow glow-1\" aria-hidden=\"true\"></div>\n      <div class=\"glow glow-2\" aria-hidden=\"true\"></div>\n      <!-- ===================== LANDING ===================== -->\n      <section class=\"screen landing\" id=\"landing\">\n        <header class=\"topbar\">\n          <div class=\"brand\">\n            <span class=\"brand-dot\"></span>\n            <span class=\"brand-name\">stranger</span>\n          </div>\n          <span class=\"pill\" id=\"online-pill\">\n            <span class=\"pill-dot\"></span><span id=\"online-count\">…</span> online\n          </span>\n        </header>\n\n        <main class=\"hero\">\n          <div class=\"orb\" aria-hidden=\"true\">\n            <span class=\"orb-ring\"></span>\n            <span class=\"orb-ring orb-ring-2\"></span>\n            <span class=\"orb-core\">?</span>\n          </div>\n\n          <h1>Two strangers.<br /><span class=\"grad\">One chat.</span></h1>\n          <p class=\"sub\">\n            Press start and you're talking to someone new, somewhere in the world.\n            No account, no name, and nothing is saved once a chat ends.\n          </p>\n\n          <button class=\"btn btn-primary btn-xl\" id=\"start-btn\">\n            <span>Start chatting</span>\n            <svg viewBox=\"0 0 24 24\" width=\"20\" height=\"20\" aria-hidden=\"true\">\n              <path d=\"M5 12h12M13 6l6 6-6 6\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" />\n            </svg>\n          </button>\n\n          <ul class=\"facts\">\n            <li><span class=\"tick\">✓</span> Text only, no sign-up</li>\n            <li><span class=\"tick\">✓</span> Skip to a new stranger anytime</li>\n            <li><span class=\"tick\">✓</span> Messages never touch a database</li>\n          </ul>\n        </main>\n\n        <footer class=\"landing-foot\">\n          <p class=\"tiny\">Be kind. This is a prototype: no moderation, and chats may be reviewed.</p>\n        </footer>\n      </section>\n\n      <!-- ===================== CHAT ===================== -->\n      <section class=\"screen chat is-hidden\" id=\"chat\">\n        <header class=\"chat-head\">\n          <button class=\"btn btn-ghost\" id=\"leave-btn\" title=\"Leave chat\" aria-label=\"Leave chat\">\n            <svg viewBox=\"0 0 24 24\" width=\"22\" height=\"22\" aria-hidden=\"true\">\n              <path d=\"M15 18l-6-6 6-6\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" />\n            </svg>\n          </button>\n          <div class=\"peer\">\n            <span class=\"peer-avatar\" id=\"peer-avatar\">?</span>\n            <div class=\"peer-meta\">\n              <span class=\"peer-name\" id=\"peer-name\">Stranger</span>\n              <span class=\"peer-status\" id=\"peer-status\">\n                <span class=\"status-dot\"></span><span id=\"peer-status-text\">looking for someone…</span>\n              </span>\n            </div>\n          </div>\n          <div class=\"head-actions\">\n            <button class=\"btn btn-next\" id=\"next-btn\">\n              Next\n              <svg viewBox=\"0 0 24 24\" width=\"18\" height=\"18\" aria-hidden=\"true\">\n                <path d=\"M4 12h13M12 5l7 7-7 7\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" />\n              </svg>\n            </button>\n          </div>\n        </header>\n\n        <div class=\"chat-body\">\n          <div class=\"thread\" id=\"thread\" aria-live=\"polite\"></div>\n\n          <div class=\"waiting-state\" id=\"waiting-state\">\n            <div class=\"wait-orb\"><span></span><span></span><b>?</b></div>\n            <p class=\"wait-title\">Looking for someone…</p>\n            <p class=\"wait-sub\">You'll be connected the moment a stranger arrives.</p>\n          </div>\n        </div>\n\n        <div class=\"typing is-hidden\" id=\"typing\">\n          <span class=\"dot\"></span><span class=\"dot\"></span><span class=\"dot\"></span>\n        </div>\n\n        <p class=\"notice\" id=\"notice\">Chats may be reviewed to keep the site safe.</p>\n\n        <form class=\"composer\" id=\"composer\" autocomplete=\"off\">\n          <input\n            id=\"input\"\n            class=\"input\"\n            type=\"text\"\n            placeholder=\"Say hi…\"\n            maxlength=\"2000\"\n            autocomplete=\"off\"\n            autocapitalize=\"sentences\"\n            enterkeyhint=\"send\"\n            disabled\n          />\n          <button class=\"send\" id=\"send-btn\" type=\"submit\" aria-label=\"Send message\" disabled>\n            <svg viewBox=\"0 0 24 24\" width=\"20\" height=\"20\" aria-hidden=\"true\">\n              <path d=\"M4 12l16-8-6 16-2.5-6.5L4 12z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linejoin=\"round\" />\n            </svg>\n          </button>\n        </form>\n      </section>\n    </div>\n\n    <div class=\"toast is-hidden\" id=\"toast\"></div>\n\n    <script src=\"/app.js\"></script>\n  </body>\n</html>\n"};

const MAX_MESSAGE_LEN = 2000;
const CONV_HISTORY = 120; // messages kept in RAM per conversation for the owner view

// ---------------------------------------------------------------- owner key

function loadAdminKey() {
  if (process.env.ADMIN_KEY) return process.env.ADMIN_KEY;
  const file = path.join(__dirname, '.admin-key');
  try {
    const existing = fs.readFileSync(file, 'utf8').trim();
    if (existing) return existing;
  } catch {
    /* first run */
  }
  const key = crypto.randomBytes(9).toString('hex');
  console.log('No ADMIN_KEY set, so this run generated one: ' + key);
  return key;
}
const ADMIN_KEY = loadAdminKey();
const adminTokens = new Set();

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

// ---------------------------------------------------------------- countries

// Timezone -> ISO country. Only used to show a stranger's country, never a city.
const TZ_COUNTRY = {
  'Africa/Cairo': 'EG', 'Africa/Alexandria': 'EG', 'Africa/Casablanca': 'MA', 'Africa/Algiers': 'DZ',
  'Africa/Tunis': 'TN', 'Africa/Tripoli': 'LY', 'Africa/Khartoum': 'SD', 'Africa/Lagos': 'NG',
  'Africa/Nairobi': 'KE', 'Africa/Accra': 'GH', 'Africa/Johannesburg': 'ZA', 'Africa/Addis_Ababa': 'ET',
  'Africa/Dar_es_Salaam': 'TZ', 'Africa/Kampala': 'UG', 'Africa/Abidjan': 'CI', 'Africa/Dakar': 'SN',
  'Asia/Riyadh': 'SA', 'Asia/Dubai': 'AE', 'Asia/Qatar': 'QA', 'Asia/Kuwait': 'KW', 'Asia/Bahrain': 'BH',
  'Asia/Muscat': 'OM', 'Asia/Amman': 'JO', 'Asia/Beirut': 'LB', 'Asia/Damascus': 'SY', 'Asia/Baghdad': 'IQ',
  'Asia/Jerusalem': 'IL', 'Asia/Gaza': 'PS', 'Asia/Hebron': 'PS', 'Asia/Istanbul': 'TR', 'Europe/Istanbul': 'TR',
  'Asia/Tehran': 'IR', 'Asia/Karachi': 'PK', 'Asia/Kolkata': 'IN', 'Asia/Calcutta': 'IN', 'Asia/Dhaka': 'BD',
  'Asia/Kathmandu': 'NP', 'Asia/Colombo': 'LK', 'Asia/Kabul': 'AF', 'Asia/Tashkent': 'UZ',
  'Asia/Almaty': 'KZ', 'Asia/Baku': 'AZ', 'Asia/Tbilisi': 'GE', 'Asia/Yerevan': 'AM',
  'Asia/Jakarta': 'ID', 'Asia/Kuala_Lumpur': 'MY', 'Asia/Singapore': 'SG', 'Asia/Manila': 'PH',
  'Asia/Bangkok': 'TH', 'Asia/Ho_Chi_Minh': 'VN', 'Asia/Hanoi': 'VN', 'Asia/Shanghai': 'CN',
  'Asia/Hong_Kong': 'HK', 'Asia/Taipei': 'TW', 'Asia/Tokyo': 'JP', 'Asia/Seoul': 'KR',
  'Europe/London': 'GB', 'Europe/Dublin': 'IE', 'Europe/Paris': 'FR', 'Europe/Berlin': 'DE',
  'Europe/Madrid': 'ES', 'Europe/Lisbon': 'PT', 'Europe/Rome': 'IT', 'Europe/Amsterdam': 'NL',
  'Europe/Brussels': 'BE', 'Europe/Zurich': 'CH', 'Europe/Vienna': 'AT', 'Europe/Stockholm': 'SE',
  'Europe/Oslo': 'NO', 'Europe/Copenhagen': 'DK', 'Europe/Helsinki': 'FI', 'Europe/Warsaw': 'PL',
  'Europe/Prague': 'CZ', 'Europe/Budapest': 'HU', 'Europe/Athens': 'GR', 'Europe/Bucharest': 'RO',
  'Europe/Kyiv': 'UA', 'Europe/Kiev': 'UA', 'Europe/Moscow': 'RU', 'Europe/Belgrade': 'RS',
  'Europe/Zagreb': 'HR', 'Europe/Sofia': 'BG', 'Europe/Riga': 'LV', 'Europe/Vilnius': 'LT',
  'Europe/Tallinn': 'EE', 'America/New_York': 'US', 'America/Chicago': 'US', 'America/Denver': 'US',
  'America/Phoenix': 'US', 'America/Los_Angeles': 'US', 'America/Anchorage': 'US',
  'America/Toronto': 'CA', 'America/Vancouver': 'CA', 'America/Edmonton': 'CA', 'America/Montreal': 'CA',
  'America/Mexico_City': 'MX', 'America/Bogota': 'CO', 'America/Lima': 'PE', 'America/Santiago': 'CL',
  'America/Buenos_Aires': 'AR', 'America/Sao_Paulo': 'BR', 'America/Caracas': 'VE', 'America/Havana': 'CU',
  'Australia/Sydney': 'AU', 'Australia/Melbourne': 'AU', 'Australia/Brisbane': 'AU', 'Australia/Perth': 'AU',
  'Pacific/Auckland': 'NZ',
};

const COUNTRY_NAMES = {
  EG: 'Egypt', MA: 'Morocco', DZ: 'Algeria', TN: 'Tunisia', LY: 'Libya', SD: 'Sudan', NG: 'Nigeria',
  KE: 'Kenya', GH: 'Ghana', ZA: 'South Africa', ET: 'Ethiopia', TZ: 'Tanzania', UG: 'Uganda',
  CI: 'Ivory Coast', SN: 'Senegal', SA: 'Saudi Arabia', AE: 'UAE', QA: 'Qatar', KW: 'Kuwait',
  BH: 'Bahrain', OM: 'Oman', JO: 'Jordan', LB: 'Lebanon', SY: 'Syria', IQ: 'Iraq', IL: 'Israel',
  PS: 'Palestine', TR: 'Turkey', IR: 'Iran', PK: 'Pakistan', IN: 'India', BD: 'Bangladesh', NP: 'Nepal',
  LK: 'Sri Lanka', AF: 'Afghanistan', UZ: 'Uzbekistan', KZ: 'Kazakhstan', AZ: 'Azerbaijan',
  GE: 'Georgia', AM: 'Armenia', ID: 'Indonesia', MY: 'Malaysia', SG: 'Singapore', PH: 'Philippines',
  TH: 'Thailand', VN: 'Vietnam', CN: 'China', HK: 'Hong Kong', TW: 'Taiwan', JP: 'Japan', KR: 'South Korea',
  GB: 'United Kingdom', IE: 'Ireland', FR: 'France', DE: 'Germany', ES: 'Spain', PT: 'Portugal',
  IT: 'Italy', NL: 'Netherlands', BE: 'Belgium', CH: 'Switzerland', AT: 'Austria', SE: 'Sweden',
  NO: 'Norway', DK: 'Denmark', FI: 'Finland', PL: 'Poland', CZ: 'Czechia', HU: 'Hungary', GR: 'Greece',
  RO: 'Romania', UA: 'Ukraine', RU: 'Russia', RS: 'Serbia', HR: 'Croatia', BG: 'Bulgaria', LV: 'Latvia',
  LT: 'Lithuania', EE: 'Estonia', US: 'United States', CA: 'Canada', MX: 'Mexico', CO: 'Colombia',
  PE: 'Peru', CL: 'Chile', AR: 'Argentina', BR: 'Brazil', VE: 'Venezuela', CU: 'Cuba',
  AU: 'Australia', NZ: 'New Zealand',
};

function flagOf(code) {
  if (!code || code.length !== 2) return '🌍';
  return String.fromCodePoint(...[...code.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

function resolveCountry(tz, lang) {
  let code = TZ_COUNTRY[tz];
  if (!code && typeof lang === 'string' && /[-_][A-Za-z]{2}$/.test(lang)) {
    const guess = lang.slice(-2).toUpperCase();
    if (COUNTRY_NAMES[guess]) code = guess;
  }
  if (!code) return { code: '', name: 'Somewhere', flag: '🌍' };
  return { code, name: COUNTRY_NAMES[code] || code, flag: flagOf(code) };
}

// ---------------------------------------------------------------- state

/** id -> session */
const sessions = new Map();
/** id -> conversation {id, a, b, startedAt, messages:[]} */
const conversations = new Map();
/** admin SSE responses */
const adminStreams = new Set();
let queue = [];

const newId = () => crypto.randomBytes(12).toString('base64url');

function createSession(meta) {
  const s = {
    id: newId(),
    res: null,
    partner: null,
    conv: null,
    closed: false,
    createdAt: Date.now(),
    country: resolveCountry(meta && meta.tz, meta && meta.lang),
  };
  sessions.set(s.id, s);
  return s;
}

function send(session, event, data) {
  if (!session || !session.res || session.closed) return;
  try {
    session.res.write(`event: ${event}\ndata: ${JSON.stringify(data || {})}\n\n`);
  } catch {
    /* the close handler cleans up */
  }
}

function broadcastAdmin(event, data) {
  const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of adminStreams) {
    try {
      res.write(frame);
    } catch {
      /* ignore */
    }
  }
}

function pairSnapshot() {
  const pairs = [];
  for (const c of conversations.values()) {
    const a = sessions.get(c.a);
    const b = sessions.get(c.b);
    if (!a || !b || a.closed || b.closed) continue;
    pairs.push({
      id: c.id,
      startedAt: c.startedAt,
      a: { id: a.id, country: a.country.name, flag: a.country.flag },
      b: { id: b.id, country: b.country.name, flag: b.country.flag },
      count: c.messages.length,
      last: c.messages.length ? c.messages[c.messages.length - 1] : null,
    });
  }
  return pairs;
}

function pushPairs() {
  broadcastAdmin('pairs', { pairs: pairSnapshot(), waiting: queue.length });
}

function tagOf(id) {
  return String(id || '').replace(/[^a-z0-9]/gi, '').slice(0, 4).toUpperCase();
}

function dropFromQueue(id) {
  queue = queue.filter((q) => q !== id);
}

function livePartner(session) {
  if (!session.partner) return null;
  const p = sessions.get(session.partner);
  return p && !p.closed ? p : null;
}

function endConversation(session) {
  const conv = session.conv && conversations.get(session.conv);
  if (conv) {
    conversations.delete(conv.id);
    pushPairs();
  }
  session.conv = null;
}

function unpair(session, reason) {
  const p = livePartner(session);
  if (p) {
    p.partner = null;
    p.conv = null;
    send(p, 'partner_left', { reason });
  }
  session.partner = null;
  endConversation(session);
  dropFromQueue(session.id);
}

function join(session) {
  unpair(session, 'left');

  const candidateId = queue.find((id) => {
    if (id === session.id) return false;
    const c = sessions.get(id);
    return c && !c.closed && !c.partner;
  });

  if (candidateId) {
    dropFromQueue(candidateId);
    const other = sessions.get(candidateId);
    other.partner = session.id;
    session.partner = other.id;

    const conv = {
      id: newId(),
      a: other.id,
      b: session.id,
      startedAt: Date.now(),
      messages: [],
    };
    conversations.set(conv.id, conv);
    other.conv = conv.id;
    session.conv = conv.id;

    // Each side only ever learns the other's country.
    send(other, 'paired', { country: session.country });
    send(session, 'paired', { country: other.country });
    pushPairs();
    return;
  }

  queue.push(session.id);
  send(session, 'waiting', { waiting: queue.length });
}

function cleanup(session) {
  if (session.closed) return;
  session.closed = true;
  unpair(session, 'disconnected');
  dropFromQueue(session.id);
  sessions.delete(session.id);
}

// ---------------------------------------------------------------- http helpers

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
};

function readBody(req, limit = 16 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        req.destroy();
        reject(new Error('body too large'));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('invalid json'));
      }
    });
    req.on('error', reject);
  });
}

function json(res, code, body) {
  const payload = JSON.stringify(body);
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
  });
  res.end(payload);
}

function serveStatic(req, res, urlPath) {
  const key = urlPath === '/' ? '/' : '/' + urlPath.replace(/^\/+/, '');
  const body = EMBEDDED[key];
  if (body === undefined) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
    return;
  }
  const buf = Buffer.from(body, 'utf8');
  res.writeHead(200, {
    'content-type': MIME[path.extname(key).toLowerCase()] || 'text/plain; charset=utf-8',
    'content-length': buf.length,
    'cache-control': 'no-cache',
  });
  res.end(buf);
}

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function isOwner(req) {
  const token = parseCookies(req).owner;
  return !!token && adminTokens.has(token);
}

function openStream(req, res, onReady) {
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  res.write('retry: 2000\n\n');
  const ping = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      /* ignore */
    }
  }, 15000);
  const done = () => {
    clearInterval(ping);
    onReady.close && onReady.close();
  };
  req.on('close', done);
  onReady.ready && onReady.ready(res);
  return res;
}

// ---------------------------------------------------------------- server

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const route = url.pathname;

  try {
    // ============ visitor API ============
    if (route === '/api/session' && req.method === 'POST') {
      const body = await readBody(req).catch(() => ({}));
      const s = createSession(body);
      return json(res, 200, { id: s.id });
    }

    if (route === '/api/stream' && req.method === 'GET') {
      const s = sessions.get(url.searchParams.get('id'));
      if (!s) return json(res, 404, { error: 'unknown session' });
      openStream(req, res, {
        ready: (r) => {
          s.res = r;
          send(s, 'ready', { id: s.id, waiting: queue.length });
        },
        close: () => {
          s.res = null;
          cleanup(s);
        },
      });
      return;
    }

    if (route === '/api/join' && req.method === 'POST') {
      const body = await readBody(req);
      const s = sessions.get(body.id);
      if (!s) return json(res, 404, { error: 'unknown session' });
      if (!s.res) return json(res, 409, { error: 'stream not open yet' });
      join(s);
      return json(res, 200, { ok: true });
    }

    if (route === '/api/message' && req.method === 'POST') {
      const body = await readBody(req);
      const s = sessions.get(body.id);
      if (!s) return json(res, 404, { error: 'unknown session' });
      const text = String(body.text || '').slice(0, MAX_MESSAGE_LEN).trim();
      if (!text) return json(res, 400, { error: 'empty message' });
      const p = livePartner(s);
      if (!p) return json(res, 409, { error: 'no partner' });

      const conv = s.conv && conversations.get(s.conv);
      if (conv) {
        const entry = { from: s.id, at: Date.now(), text, country: s.country.name };
        conv.messages.push(entry);
        if (conv.messages.length > CONV_HISTORY) conv.messages.shift();
        broadcastAdmin('message', { convId: conv.id, ...entry });
      }
      send(p, 'message', { text });
      return json(res, 200, { ok: true });
    }

    if (route === '/api/typing' && req.method === 'POST') {
      const body = await readBody(req);
      const s = sessions.get(body.id);
      if (!s) return json(res, 404, { error: 'unknown session' });
      const p = livePartner(s);
      if (p) send(p, 'typing', {});
      return json(res, 200, { ok: true });
    }

    if (route === '/api/next' && req.method === 'POST') {
      const body = await readBody(req);
      const s = sessions.get(body.id);
      if (!s) return json(res, 404, { error: 'unknown session' });
      join(s);
      return json(res, 200, { ok: true });
    }

    if (route === '/api/leave' && req.method === 'POST') {
      const body = await readBody(req);
      const s = sessions.get(body.id);
      if (s) unpair(s, 'left');
      return json(res, 200, { ok: true });
    }

    // ============ owner dashboard ============
    if (route === '/api/owner/login' && req.method === 'POST') {
      const body = await readBody(req);
      if (!safeEqual(body.key || '', ADMIN_KEY)) {
        await new Promise((r) => setTimeout(r, 600)); // slow down guessing
        return json(res, 401, { error: 'wrong key' });
      }
      const token = crypto.randomBytes(24).toString('base64url');
      adminTokens.add(token);
      res.setHeader(
        'set-cookie',
        `owner=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200`
      );
      return json(res, 200, { ok: true });
    }

    if (route === '/api/owner/logout' && req.method === 'POST') {
      const token = parseCookies(req).owner;
      if (token) adminTokens.delete(token);
      res.setHeader('set-cookie', 'owner=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
      return json(res, 200, { ok: true });
    }

    if (route === '/api/owner/state' && req.method === 'GET') {
      if (!isOwner(req)) return json(res, 401, { error: 'locked' });
      return json(res, 200, { pairs: pairSnapshot() });
    }

    if (route === '/api/owner/stream' && req.method === 'GET') {
      if (!isOwner(req)) return json(res, 401, { error: 'locked' });
      openStream(req, res, {
        ready: (r) => {
          adminStreams.add(r);
          const convId = url.searchParams.get('conv');
          const conv = convId && conversations.get(convId);
          if (conv) {
            r.write(
              `event: history\ndata: ${JSON.stringify({
                convId: conv.id,
                messages: conv.messages.map((m) => ({
                  from: m.from,
                  text: m.text,
                  at: m.at,
                  country: m.country,
                })),
              })}\n\n`
            );
          }
          r.write(
            `event: pairs\ndata: ${JSON.stringify({ pairs: pairSnapshot(), waiting: queue.length })}\n\n`
          );
        },
        close: () => {
          /* the response object is removed on close below */
        },
      });
      // openStream's close hook can't see the response, so track it here:
      const thisRes = res;
      res.on('close', () => adminStreams.delete(thisRes));
      return;
    }

    if (route === '/healthz') {
      return json(res, 200, { ok: true, online: sessions.size, waiting: queue.length, pairs: conversations.size });
    }

    if (route === '/robots.txt') {
      res.writeHead(200, { 'content-type': 'text/plain' }).end('User-agent: *\nDisallow: /owner\n');
      return;
    }

    // The dashboard page itself is served, but it renders nothing without the key.
    if (route === '/owner') return serveStatic(req, res, '/owner.html');

    if (req.method === 'GET') return serveStatic(req, res, route);
    return json(res, 405, { error: 'method not allowed' });
  } catch (err) {
    json(res, 400, { error: String(err && err.message ? err.message : err) });
  }
});

setInterval(() => {
  const cutoff = Date.now() - 10 * 60 * 1000;
  for (const s of sessions.values()) if (!s.res && s.createdAt < cutoff) cleanup(s);
}, 60 * 1000).unref();

server.listen(PORT, () => {
  console.log(`Stranger chat running at  http://localhost:${PORT}`);
  console.log(`Owner dashboard        at  http://localhost:${PORT}/owner`);
  console.log(`Owner key              :   ${ADMIN_KEY}`);
});
