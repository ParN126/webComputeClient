// Both endpoints take the same base64 definition. Only a solve needs values.
export function encode(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => resolve(reader.result.split(',')[1])
    reader.readAsDataURL(file)
  })
}

function baseUrl(value) {
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
    throw Error('Enter an HTTP or HTTPS base URL without credentials, query or fragment.')
  url.pathname = url.pathname.replace(/\/*$/, '/')
  return url.href
}


export function connection(mode, server, key, urls) {
  const url = baseUrl(server.value)
  server.value = urls[mode.value] = url
  const apiKey = mode.value === 'remote' ? key.value.trim() : ''
  if (apiKey && !url.startsWith('https:')) throw Error('Use HTTPS for a remote API key.')

  return async (endpoint, algo, values, signal) => {
    const headers = { 'Content-Type': 'application/json' }
    if (apiKey) headers.RhinoComputeKey = apiKey
    const response = await fetch(url + endpoint, {
      method: 'POST', headers, signal, body: JSON.stringify({ algo, values })
    })
    const body = await response.text()
    if (!response.ok) throw Error(endpoint + ' (' + response.status + ') ' + body.slice(0, 300))
    const result = JSON.parse(body)
    const errors = result.errors ?? result.Errors
    if (errors?.length) throw Error([errors].flat().join(' '))
    return result
  }
}

// Compute stores each branch under its Grasshopper path, e.g. "0;1".
export function tree(name, branches) {
  const InnerTree = {}
  for (const [path, items] of Object.entries(branches)) {
    const key = path.replace(/^\{(.*)\}$/, '$1')
    if (!/^\d+(;\d+)*$/.test(key) || !Array.isArray(items))
      throw Error(name + ' requires paths mapped to arrays.')
    InnerTree[key] = items.map(value => ({ data: JSON.stringify(value) }))
  }
  return { ParamName: name, InnerTree }
}

export function unpack(item) {
  try { return JSON.parse(item.data) }
  catch { return item.data }
}
