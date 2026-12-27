import copy
import re
import sys
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / '_organizer'))
import model  # noqa: E402

TEXT = (ROOT / 'locations.js').read_text('utf-8')

SMALL = '''const make = (dir) => (file) => `images/${dir}/${file}`;

const sf = make('sf');
const napa = make('napa');

export const locations = [
  {
    id: 'california',
    name: 'California',
    lat: 37.70,
    lng: -122.4194,
    places: { 'sf': 'San Francisco', 'napa': 'Napa' },
    photos: [
      // San Francisco
      sf('a.jpg'),
      // sf('b.jpg'), // too dark
      sf('c.jpg'),
      // Napa
      napa('d.jpg'),
    ],
  },
  {
    id: 'maine',
    name: 'Maine',
    lat: 44.3386,
    lng: -68.2733,
    places: { 'acadia': 'Acadia' },
    photos: [
    ],
  },
].filter((loc) => loc.photos.length > 0);
'''


def pin(draft, pid):
    return next(p for p in draft['pins'] if p['id'] == pid)


def paths(draft):
    return [ph['path'] for p in draft['pins'] for ph in p['photos']]


class ModelTest(unittest.TestCase):
    def setUp(self):
        self.loc = model.parse(SMALL)
        self.draft = model.draft_of(self.loc)

    def render(self):
        """The text for the edited draft, after checking that it reads back the same."""
        text = model.render(self.loc, self.draft)
        self.assertEqual(model.draft_of(model.parse(text)), self.draft)
        return text

    def test_round_trip(self):
        for text in (TEXT, SMALL):
            loc = model.parse(text)
            self.assertEqual(model.render(loc, model.draft_of(loc)), text)

    def test_counts(self):
        files = sorted(str(p.relative_to(ROOT)) for p in (ROOT / 'images').glob('**/*.jpg'))
        self.assertTrue(files)
        self.assertEqual(sorted(paths(model.draft_of(model.parse(TEXT)))), files)

    def test_hide_and_show(self):
        loc = model.parse(TEXT)
        draft = model.draft_of(loc)
        photo = next(ph for ph in draft['pins'][0]['photos'] if ph['live'])
        name = photo['path'].split('/')[-1]
        photo['live'] = False
        hidden = model.render(loc, draft)
        changed = [(a, b) for a, b in zip(TEXT.split('\n'), hidden.split('\n'), strict=True) if a != b]
        self.assertEqual(len(changed), 1)
        self.assertIn(f"'{name}'", changed[0][0])
        self.assertEqual(changed[0][1], changed[0][0].replace('      ', '      // ', 1))
        again = model.parse(hidden)
        draft = model.draft_of(again)
        next(ph for ph in draft['pins'][0]['photos'] if ph['path'] == photo['path'])['live'] = True
        self.assertEqual(model.render(again, draft), TEXT)

    def test_reorder_across_places(self):
        photos = pin(self.draft, 'california')['photos']
        photos.insert(1, photos.pop())
        text = self.render()
        self.assertEqual(re.findall(r'^      // ([A-Z].*)$', text, re.M),
                         ['San Francisco', 'Napa', 'San Francisco'])
        self.assertEqual(paths(self.draft),
                         ['images/sf/a.jpg', 'images/napa/d.jpg', 'images/sf/b.jpg', 'images/sf/c.jpg'])

    def test_move_to_another_pin(self):
        photos = pin(self.draft, 'california')['photos']
        photos[2]['place'] = 'Napa'
        self.assertIn("places: { 'sf': 'San Francisco', 'napa': 'Napa', 'sf/c.jpg': 'Napa' }", self.render())
        pin(self.draft, 'maine')['photos'] = [photos.pop(0), photos.pop(1)]
        pin(self.draft, 'maine')['photos'][0]['place'] = 'Acadia'
        self.assertRegex(self.render(), r"places: \{ 'sf': '\w+', 'sf/\w\.jpg': '\w+' \}")

    def test_new_pin(self):
        photo = pin(self.draft, 'california')['photos'].pop()
        self.draft['pins'].append({'id': 'napa', 'name': 'Napa', 'lat': 38.2975, 'lng': -122.0, 'photos': [photo]})
        self.assertIn("    id: 'napa',\n    name: 'Napa',\n    lat: 38.2975,\n    lng: -122.0,\n"
                      "    places: { 'napa': 'Napa' },\n    photos: [\n      napa('d.jpg'),\n", self.render())

    def test_trailing_comment_stays_with_its_photo(self):
        photos = pin(self.draft, 'california')['photos']
        pin(self.draft, 'maine')['photos'].append(photos.pop(1))
        self.assertRegex(self.render(), r"id: 'maine'[^$]*      // sf\('b\.jpg'\), // too dark\n")

    def test_empty_pin_keeps_its_places(self):
        self.assertIn("places: { 'acadia': 'Acadia' },\n    photos: [\n    ],", self.render())
        pin(self.draft, 'maine')['photos'] = pin(self.draft, 'california')['photos']
        pin(self.draft, 'california')['photos'] = []
        self.assertIn("places: { 'sf': 'San Francisco', 'napa': 'Napa' },\n    photos: [\n    ],", self.render())

    def test_unknown_line_is_an_error(self):
        for line in ('// some remark', "tahoe('x.jpg'),", 'sf("x.jpg"),'):
            text = SMALL.replace("      sf('c.jpg'),", f'      {line}')
            number = text.split('\n').index(f'      {line}') + 1
            with self.assertRaisesRegex(model.ParseError, f'line {number}: not understood: {re.escape(line)}'):
                model.parse(text)

    def test_new_folder_gets_a_helper(self):
        draft = copy.deepcopy(self.draft)
        for path in ('images/new-zealand/x.jpg', 'images/2nd-trip/y.jpg'):
            pin(draft, 'maine')['photos'].append({'path': path, 'live': True, 'place': 'Far away'})
        text = model.render(self.loc, draft)
        self.assertIn("const newZealand = make('new-zealand');\n", text)
        self.assertIn("      newZealand('x.jpg'),\n      p2ndTrip('y.jpg'),\n", text)
        self.assertEqual(model.draft_of(model.parse(text)), draft)


if __name__ == '__main__':
    unittest.main()
