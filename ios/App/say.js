// What the page is asked to do for a « Dis-moi »: open its box and put in it what was said, `words`
// after what is already being written, and `photo` (a JPEG, in base64). It answers whether the page
// took them; without either, whether the box is open and can be written in.
async function say(words, photo) {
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
  if (!box.matches(':popover-open')) box.showPopover()
  const field = await until(() => box.querySelector('.say-field:enabled'))
  if (field === null) return false

  // Again until the page, alive, lights the button for them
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

  // Where Claude reads, and again until the page, alive, empties the input it took it from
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
