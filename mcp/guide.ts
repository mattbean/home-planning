// What Claude knows about designing homes in Roomy. INSTRUCTIONS goes to
// every client when the server connects; GUIDE is read with get_design_guide.

export const INSTRUCTIONS = `Roomy is a home planner on this Mac. With these tools you create and edit floor plans; the person sees every change live in the Roomy app and can undo it there.

To design a home from a description: read get_design_guide once, then create_plan, then build it with a few edit_plan batches (rooms first, then doors and windows, then stairs and furniture). Then run check_plan and render_plan, fix what they show, and finish with a short summary of the rooms, the total area and your assumptions. Don't ask questions before you start unless the brief is truly unclear; state your assumptions instead.

Conventions: lengths are in the plan's units (feet for imperial plans, meters for metric). North is up: x grows east, y grows south, and a room's x/y is its northwest corner. Place rooms with next_to + side so their walls line up exactly. Refer to rooms by name.

Don't overwrite a plan the person made unless they ask; make a new plan instead. Every change is kept, so revert_plan can undo it.`

export const GUIDE = `# Designing homes in Roomy

## How Roomy plans work
- A plan has floors; a floor has rooms, openings (doors, windows, sliders, open walls) and furniture.
- Rooms are rectangles (add_room) or polygons (add_room_shape, for an L-shaped room). Walls build themselves where rooms meet, and outside walls are thicker. Two rooms share a wall only where their edges touch exactly, so attach rooms with next_to + side (+ align), or give exact coordinates on a whole-foot grid.
- x grows east, y grows south: north is up. A room's x/y is its northwest corner. Lengths are in the plan's units.
- A door between two rooms needs a shared wall. A window or front door needs an outside wall on that side of the room.
- open_wall removes the wall between two rooms (open plan); the rooms stay separate spaces with their own labels.
- Stairs are furniture (type "stairs", 3' × 11'). Put them in a hall or living space, and put a hall or landing directly above them on the next floor. Upper floors are reached only by stairs.
- furnish lays out furniture for bedrooms, living rooms, dining rooms, kitchens, baths, offices, laundry, garages and decks. Use place for anything specific ("a piano on the west wall").

## From a sentence to a plan
1. Program. Turn the brief into a room list with sizes, floors, and which rooms connect. Use the sizes below. A "3-bed, 2-bath" home has a primary bedroom with its own bath, two more bedrooms, a shared bath, plus living, kitchen, dining, entry and a hallway. Add laundry, a closet or two, and a garage or deck if the brief suggests them.
2. Footprint and zones. Keep it compact: a rectangle or an L. Put the public zone (entry, living, kitchen, dining) by the front door; the private zone (bedrooms, baths) together and away from the entry; service rooms (laundry, mudroom, garage) between the kitchen and a side door.
3. Circulation. A hallway 3.5'–4' (1.1–1.2 m) wide links the bedrooms and baths. Never make people walk through a bedroom or bathroom to reach another room. Kitchen, dining and living usually open to each other with open_wall.
4. Lay out the rooms. Work around the footprint with next_to so there are no gaps or overlaps; a gap becomes a sealed void and an overlap is an error. Line rooms up on a 1' (0.25 m) grid.
5. Openings. Front door (36") on the entry; a back or side door; interior doors (32", or 30" for closets and baths) from the hallway; every bathroom gets a door. Put doors near a corner (at: 0.15 or 0.85) rather than mid-wall, so the walls stay free for beds, sofas and dressers. Sliders onto decks and patios. A garage door is an add_door with type "opening", 9' wide per car. Windows on each outside wall of living spaces and in every bedroom (two in corner rooms); none in closets.
6. Upper floors. Keep them over the floor below. Stack the stairs, with a landing or hall above them.
7. Furnish every room (furnish with room "all"), then run check_plan. Fix every error and most warnings. Then render_plan and look at it: rooms too long and thin, doors that open into furniture, rooms with no windows, dead corners.
8. Summarize: the rooms and their sizes, the total area, what you assumed, and two or three variations worth trying.

## Typical sizes (feet · meters)
| Room | Compact | Typical | Generous |
|---|---|---|---|
| Bedroom | 10×10 · 3×3 | 11×12 · 3.4×3.6 | 12×14 · 3.6×4.2 |
| Primary bedroom | 12×13 · 3.6×4 | 14×16 · 4.2×4.8 | 16×18 · 4.8×5.4 |
| Walk-in closet | 5×6 · 1.5×1.8 | 6×8 · 1.8×2.4 | 8×10 · 2.4×3 |
| Reach-in closet | 2×5 · 0.6×1.5 | 2×6 · 0.6×1.8 | |
| Full bath | 5×8 · 1.5×2.4 | 8×9 · 2.4×2.7 | 9×12 · 2.7×3.6 |
| Powder room | 4×5 · 1.2×1.5 | 5×6 · 1.5×1.8 | |
| Living room | 12×14 · 3.6×4.2 | 16×18 · 4.8×5.4 | 18×22 · 5.4×6.6 |
| Kitchen | 10×10 · 3×3 | 12×14 · 3.6×4.2 | 14×18 · 4.2×5.4 (an island needs 12' / 3.7 m across) |
| Dining room | 10×11 · 3×3.3 | 12×14 · 3.6×4.2 | 14×16 · 4.2×4.8 |
| Office | 9×10 · 2.7×3 | 10×12 · 3×3.6 | |
| Laundry | 5×7 · 1.5×2.1 | 6×8 · 1.8×2.4 | |
| Entry / foyer | 6×6 · 1.8×1.8 | 8×10 · 2.4×3 | |
| Hallway | 3.5' · 1.1 m wide | 4' · 1.2 m wide | |
| Garage | 1 car 12×22 · 3.7×6.7 | 2 cars 22×22 · 6.7×6.7 | 3 cars 32×22 · 9.8×6.7 |
| Deck / porch | 8' · 2.4 m deep | 12×16 · 3.6×4.8 | |

## Rules of thumb
- Ceilings: 8'–9' (2.4–2.7 m). A great room or loft can go to 12'–18' (set ceiling on the room).
- Walkways: 36" (0.9 m) around beds and between furniture; 42"–48" (1.1–1.2 m) between counters and an island.
- Bedrooms: at least 70 sq ft (6.5 m²), 7' (2.1 m) across, a window, and ideally a closet.
- Stairs need about 3' × 11' (0.9 × 3.4 m) plus 3' (0.9 m) clear at the top and bottom.
- Typical areas: 1-bed 600–800 sq ft; 2-bed 900–1,200; 3-bed 1,400–2,000; 4-bed 2,000–2,800.
`
