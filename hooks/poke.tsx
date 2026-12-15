import type { ClientModule } from 'claude-code'

/**
 * Draws nothing over your Myco-Brawn and posts "poke" on each left click there: no button, so nothing shows on hover
 * and nothing hints that it can be clicked.
 */
const Poke: ClientModule<null, null> = (_props, surface) => {
  const { Box } = surface.elements
  surface.onPointer(event => {
    if (event.type === 'down' && event.button === 'left') surface.post('poke')
  })
  return <Box width="100%" height="100%" />
}
export default Poke
