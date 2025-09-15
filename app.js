/* static/app.js — improved UX: drag/drop, upload progress, copy, download, QR share */

const API_BASE = "" // same origin

// small helpers
const $ = id => document.getElementById(id)
const show = (id, v=true) => $(id).hidden = !v
const text = (id, s) => $(id).textContent = s

/* ---------- Drag & drop + file input ---------- */
const dropzone = $('dropzone')
const fileInput = $('file-input')
const chooseBtn = $('choose-file-btn')
const fileInfo = $('file-info')

let selectedFile = null

chooseBtn.addEventListener('click', (e) => {
  e.preventDefault()
  fileInput.click()
})

fileInput.addEventListener('change', (e) => {
  if (e.target.files && e.target.files.length) {
    handleFileSelect(e.target.files[0])
  }
})

dropzone.addEventListener('dragover', (e) => {
  e.preventDefault()
  dropzone.classList.add('dragover')
})
dropzone.addEventListener('dragleave', (e) => {
  dropzone.classList.remove('dragover')
})
dropzone.addEventListener('drop', (e) => {
  e.preventDefault()
  dropzone.classList.remove('dragover')
  const f = e.dataTransfer.files && e.dataTransfer.files[0]
  if (f) handleFileSelect(f)
})

function handleFileSelect(file) {
  selectedFile = file
  fileInfo.hidden = false
  fileInfo.textContent = `Selected file: ${file.name} • ${Math.round(file.size/1024)} KB`
  // optionally show preview for small text files
  if (file.type.startsWith('text') && file.size < 200*1024) {
    const reader = new FileReader()
    reader.onload = () => {
      const txt = reader.result
      $('content').value = txt
    }
    reader.readAsText(file)
  }
}

/* ---------- AI helpers (same endpoints as before) ---------- */
async function aiRequest(action, payload){
  try {
    const res = await fetch(`/ai/${action}`, {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify(payload)
    })
    if(!res.ok) {
      const t = await res.text()
      throw new Error(t || `${res.status}`)
    }
    return await res.json()
  } catch(err) {
    console.warn("AI failed:", err)
    // simple client fallback (same as earlier)
    if(action === 'suggest_title'){
      const t = payload.content ? payload.content.trim().split('\n')[0].slice(0,60) : "Untitled Capsule"
      return {title: t || "Untitled Capsule (fallback)"}
    } else if(action === 'summarize'){
      const s = payload.content ? payload.content.trim().split('\n').slice(0,3).join(' ') : ""
      return {summary: (s || "No content to summarize").slice(0,240)}
    } else if(action === 'polish'){
      const p = payload.content ? payload.content.trim() : ""
      return {polished: (p ? p.charAt(0).toUpperCase() + p.slice(1) : "")}
    }
    throw err
  }
}

/* AI buttons */
$('ai-suggest-title').addEventListener('click', async ()=>{
  const content = $('content').value
  text('create-result', 'Thinking...')
  const r = await aiRequest('suggest_title', {content})
  if (r.title) $('title').value = r.title
  text('create-result', JSON.stringify(r, null, 2))
})

$('ai-summarize').addEventListener('click', async ()=>{
  const content = $('content').value
  text('create-result', 'Summarizing...')
  const r = await aiRequest('summarize', {content})
  text('create-result', JSON.stringify(r, null, 2))
})

$('ai-polish').addEventListener('click', async ()=>{
  const content = $('content').value
  text('create-result', 'Polishing...')
  const r = await aiRequest('polish', {content})
  if (r.polished) $('content').value = r.polished
  text('create-result', JSON.stringify(r, null, 2))
})

/* ---------- Create capsule with progress (XHR) ---------- */
$('create-btn').addEventListener('click', async ()=>{
  const owner = $('owner').value
  const titleVal = $('title').value || 'Untitled'
  const unlock_at = $('unlock_at').value
  const password = $('password').value || null
  const group = $('group').checked
  const metadata = ''

  // build content as base64: if a file is selected we will upload the file bytes,
  // else use textarea content
  let bodyForm = null
  let contentB64 = null

  if (selectedFile) {
    // use FormData to send file as binary; server expects base64 JSON, so we'll read file to base64 and send via JSON
    const reader = new FileReader()
    reader.onload = async (ev) => {
      const arrBuff = ev.target.result
      const bytes = new Uint8Array(arrBuff)
      // convert to base64
      const binary = Array.from(bytes).map(b => String.fromCharCode(b)).join('')
      const b64 = btoa(binary)
      await createWithXHR({
        title: titleVal,
        owner,
        unlock_at,
        password,
        content_base64: b64,
        group,
        metadata
      })
    }
    reader.readAsArrayBuffer(selectedFile)
  } else {
    contentB64 = btoa(unescape(encodeURIComponent($('content').value || "")))
    await createWithXHR({
      title: titleVal,
      owner,
      unlock_at,
      password,
      content_base64: contentB64,
      group,
      metadata
    })
  }
})

function createWithXHR(payload) {
  return new Promise((resolve, reject) => {
    // Validation
    if (!payload.owner || !payload.unlock_at || !payload.content_base64) {
      text('create-result', 'Owner, unlock_at, and content are required.')
      reject("validation")
      return
    }

    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/create', true)
    xhr.setRequestHeader('Content-Type', 'application/json')

    // show progress UI
    show('upload-progress', true)
    show('create-result', true)
    $('upload-progress-bar').style.width = '0%'
    $('upload-progress-text').textContent = '0%'

    // Note: For a JSON body, browsers don't provide upload progress for small payloads reliably.
    // But we can emulate progress for large file uploads by watching read progress before sending.
    // For true progress with large files use multipart/form-data and server streaming endpoints.
    let lastPct = 0
    const fakeInterval = setInterval(()=> {
      lastPct = Math.min(90, lastPct + Math.random()*10)
      $('upload-progress-bar').style.width = `${Math.floor(lastPct)}%`
      $('upload-progress-text').textContent = `${Math.floor(lastPct)}%`
    }, 150)

    xhr.onreadystatechange = () => {
      if (xhr.readyState === 4) {
        clearInterval(fakeInterval)
        if (xhr.status >= 200 && xhr.status < 300) {
          $('upload-progress-bar').style.width = '100%'
          $('upload-progress-text').textContent = '100%'
          try {
            const data = JSON.parse(xhr.responseText)
            text('create-result', JSON.stringify(data, null, 2))
            // show post-create area and wire copy/download/QR buttons
            setupPostCreate(data)
            resolve(data)
          } catch (err) {
            text('create-result', 'Created but could not parse response: ' + xhr.responseText)
            resolve(xhr.responseText)
          }
        } else {
          text('create-result', `Error ${xhr.status}: ${xhr.responseText}`)
          reject(xhr.responseText)
        }
        setTimeout(()=> show('upload-progress', false), 800)
      }
    }

    xhr.onerror = (e)=> {
      clearInterval(fakeInterval)
      show('upload-progress', false)
      text('create-result', 'Network error.')
      reject(e)
    }

    xhr.send(JSON.stringify(payload))
  })
}

/* ---------- Post-create utilities: copy ephemeral key, download, copy group, QR ---------- */
function setupPostCreate(data){
  show('post-create', true)
  const ephemeral = data.ephemeral_key_base64
  const group_token = data.group_token

  // Copy ephemeral key
  $('copy-ephemeral').onclick = () => {
    if (!ephemeral) return alert('No ephemeral key returned (you provided a password).')
    navigator.clipboard.writeText(ephemeral).then(()=> alert('Ephemeral key copied to clipboard'))
  }

  // Download ephemeral key as file
  $('download-ephemeral').onclick = () => {
    if (!ephemeral) return alert('No ephemeral key to download.')
    const blob = new Blob([ephemeral], {type:'text/plain'})
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `capsule_${data.capsule_id}_ephemeral_key.txt`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  // Copy group token
  $('copy-group').onclick = () => {
    if (!group_token) return alert('No group token returned (not a group capsule).')
    navigator.clipboard.writeText(group_token).then(()=> alert('Group token copied'))
  }

  // Show QR for group token
  $('qr-group').onclick = () => {
    if (!group_token) return alert('No group token to show as QR.')
    const qrArea = $('qr-area')
    qrArea.hidden = false
    // Use public QR generator service to create a small QR image of the token or share URL
    const payload = encodeURIComponent(String(group_token))
    // Optionally create a retrieval URL to encode; here we encode the token alone
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${payload}`
    qrArea.innerHTML = `<img alt="Group token QR" src="${qrUrl}" />`
  }
}

/* ---------- Retrieve, Info, Revoke (same as earlier) ---------- */
$('retrieve-btn').addEventListener('click', async ()=>{
  const payload = {
    capsule_id: Number($('retrieve-id').value),
    owner: $('retrieve-owner').value,
    password: $('retrieve-password').value || null,
    group_token: $('group-token').value || null,
  }
  text('retrieve-result','Retrieving...')
  try{
    const res = await fetch('/retrieve',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})
    if(res.status === 200){
      const data = await res.json()
      const textDecoded = decodeURIComponent(escape(atob(data.content_base64)))
      data.content = textDecoded
      text('retrieve-result', JSON.stringify(data, null, 2))
    } else {
      const txt = await res.text()
      text('retrieve-result', `Error ${res.status}: ${txt}`)
    }
  }catch(err){
    text('retrieve-result','Error: '+err.message)
  }
})

$('info-btn').addEventListener('click', async ()=>{
  const id = Number($('retrieve-id').value)
  if(!id){ text('retrieve-result','Enter capsule id'); return }
  try{
    const res = await fetch(`/info/${id}`)
    const data = await res.json()
    text('retrieve-result', JSON.stringify(data, null, 2))
  }catch(err){
    text('retrieve-result','Error: '+err.message)
  }
})

$('revoke-btn').addEventListener('click', async ()=>{
  const payload = {
    capsule_id: Number($('revoke-id').value),
    owner: $('revoke-owner').value,
    password: $('revoke-password').value
  }
  text('revoke-result','Revoking...')
  try{
    const res = await fetch('/revoke',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})
    const data = await res.json()
    if(!res.ok) throw new Error(JSON.stringify(data))
    text('revoke-result', JSON.stringify(data, null, 2))
  }catch(err){
    text('revoke-result','Error: '+err.message)
  }
})

/* ---------- small UX: clear selected file when user edits content textarea ---------- */
$('content').addEventListener('input', () => {
  // If user types, assume they prefer text; keep selectedFile but don't override content with file
})

