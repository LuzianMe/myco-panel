// The invented bakery's notes the README images and the demo are drawn from.
const notes: Record<string, string> = {}
const add = (path: string, area: string, links: string[]) => {
  notes[path] = `---\narea: ${area}\n---\n${links.map(l => `[[${l}]]`).join(' ')}`
}
add('plans/spring-menu.md', 'Plans', ['rye-loaf', 'allergens', 'pricing', 'suppliers', 'seasonal-fruit', 'second-oven'])
add('plans/second-oven.md', 'Plans', ['pricing', 'equipment', 'opening-hours'])
add('plans/summer-menu.md', 'Plans', ['spring-menu', 'seasonal-fruit'])
add('plans/catering.md', 'Plans', ['pricing', 'allergens'])
add('plans/holiday-orders.md', 'Plans', ['opening-hours', 'staff-rota'])
add('plans/website-refresh.md', 'Plans', ['website'])
for (const [name, extra] of [
  ['rye-loaf', ['sourdough-starter', 'flours']],
  ['sourdough-starter', ['flours']],
  ['croissants', ['butter', 'flours']],
  ['baguette', ['flours', 'sourdough-starter']],
  ['seeded-rolls', ['rye-loaf', 'flours']],
  ['cinnamon-buns', ['butter']],
  ['focaccia', ['flours']],
  ['seasonal-fruit', ['suppliers']],
] as const)
  add(`recipes/${name}.md`, 'Recipes', [...extra])
for (const [name, extra] of [
  ['suppliers', ['flours', 'butter']],
  ['flours', []],
  ['butter', []],
  ['packaging', ['suppliers']],
  ['deliveries', ['suppliers', 'opening-hours']],
] as const)
  add(`supply/${name}.md`, 'Supply', [...extra])
for (const [name, extra] of [
  ['allergens', ['rye-loaf', 'croissants', 'seeded-rolls']],
  ['hygiene', ['equipment']],
  ['inspections', ['hygiene']],
  ['labels', ['allergens', 'packaging']],
] as const)
  add(`safety/${name}.md`, 'Safety', [...extra])
for (const [name, extra] of [
  ['pricing', ['flours', 'butter']],
  ['opening-hours', []],
  ['staff-rota', ['opening-hours']],
  ['website', ['menu-photos', 'opening-hours']],
  ['till', ['pricing']],
  ['equipment', []],
  ['loyalty-cards', ['till']],
] as const)
  add(`shop/${name}.md`, 'Shop', [...extra])
for (const [name, extra] of [
  ['2026-02', ['spring-menu']],
  ['2026-03', ['second-oven']],
  ['meetings', ['staff-rota']],
  ['ideas', ['summer-menu']],
  ['menu-photos', ['website']],
  ['customer-notes', ['allergens']],
] as const)
  add(`logs/${name}.md`, 'Log', [...extra])

export { notes }
