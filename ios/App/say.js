// What the app asks of the site for a « Dis-moi »: open its box and put in it what was said, `words`
// after what is already being written there, and `photo` (a JPEG, in base64). It answers whether the
// page took them; with neither, whether it has opened its box.
async function say(words, photo) {
  // Five seconds at most
  const until = async (found) => {
    for (let tries = 0; tries < 50; tries += 1) {
      const it = found()
      if (it) return it
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    return null
  }
  const box = document.querySelector('#say')
  if (box === null) return false

  // By the site's own shortcut, which only a page that is alive hears: it would close, as it comes
  // alive, a box opened from here
  const open = await until(() => {
    if (box.matches(':popover-open')) return true
    const shortcut = { key: 'k', ctrlKey: true, bubbles: true }
    document.body.dispatchEvent(new KeyboardEvent('keydown', shortcut))
    return false
  })
  if (open === null) return false
  if (words === null && photo === null) return true

  // An answer on screen leaves no field, but « Dire autre chose »
  const sorted = box.dataset.state === 'Sorted' && box.querySelector('.drafts') === null
  if (sorted || box.dataset.state === 'Answered') {
    box.querySelector('.say-foot button:last-child').click()
  }
  const field = await until(() => box.querySelector('.say-field:enabled'))
  if (field === null) return false

  // Until the page lights the button for them
  if (words !== null) {
    const all = (field.value === '' ? words : `${field.value}\n${words}`).slice(0, field.maxLength)
    const taken = await until(() => {
      if (field.value === all && box.querySelector('.say-send:enabled') !== null) return true
      field.value = all
      field.dispatchEvent(new Event('input', { bubbles: true }))
      return false
    })
    if (taken === null) return false
  }

  // Until the page empties the input it takes a photo from. There is none where Claude does not read
  const input = box.querySelector('#say-file')
  if (photo !== null && input !== null) {
    const picture = await (await fetch(`data:image/jpeg;base64,${photo}`)).blob()
    const given = new DataTransfer()
    given.items.add(new File([picture], 'photo.jpg', { type: 'image/jpeg' }))
    let asked = false
    const taken = await until(() => {
      if (asked && input.files.length === 0) return true
      input.files = given.files
      input.dispatchEvent(new Event('change', { bubbles: true }))
      asked = true
      return false
    })
    if (taken === null) return false
  }
  return true
}
