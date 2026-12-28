// To exclude a photo, prefix its line with // — to include, remove the //.
// Order in the array = order in the lightbox.
// name labels the pin on the globe. places maps each image folder in the pin to
// the place the lightbox shows for its photos ("New York, NY"); a pin can
// cover several places.
// One photo can have its own label: 'sf/x.jpg': 'Napa' in places wins over 'sf'.
// A pin with no live photo is left off the site.
// _organizer/ reads and writes this file; it stops at a line it does not know.
// Old place URLs that moved are in MOVED in build-travel.py.

const make = (dir) => (file) => `images/${dir}/${file}`;

const sf = make('sf');
const ahm = make('ahmedabad');
const atl = make('atitlan');
const acadia = make('acadia');
const antigua = make('antigua');
const baylands = make('baylands');
const davenport = make('davenport');
const hallstatt = make('hallstatt');
const hmb = make('hmb');
const lah = make('lah');
const napa = make('napa');
const nyc = make('nyc');
const paFarm = make('pa-farm');
const pittsburgh = make('pittsburgh');
const salzburg = make('salzburg');
const santaCruz = make('santa-cruz');
const tahoe = make('tahoe');
const villanova = make('villanova');
const yosemite = make('yosemite');

export const locations = [
  {
    id: 'india',
    name: 'India',
    lat: 23.0225,
    lng: 72.5714,
    places: { 'ahmedabad': 'Ahmedabad' },
    photos: [
      ahm('under-the-neem-tree.jpg'),
      ahm('woman-and-bulls-janak-farm.jpg'),
      ahm('manekchowk-man-in-mosque.jpg'),
      ahm('manekchowk-fabrics.jpg'),
      ahm('retro-radio.jpg'),
      ahm('dadi-outside-her-apartment.jpg'),
      ahm('dadis-hands-fruit-stand.jpg'),
      ahm('dadi-amul-busy-street.jpg'),
      ahm('dadi-at-dannys.jpg'),
      ahm('dadi-hailing-a-rickshaw.jpg'),
      ahm('dadi-walking-out-of-apartment.jpg'),
      ahm('dadis-apartment-pipes.jpg'),
      ahm('bull-courtyard-by-mariott.jpg'),
      ahm('manekchowk-fresh-fruits.jpg'),
      // ahm('entrance-to-janak-farmhouse.jpg'),
      // ahm('janak-farm-log-between-two-trees.jpg'),
      // ahm('janak-farm-pool-house-and-lake.jpg'),
      // ahm('janak-farmhouse-navratri-garba-bug-repellent-smoke.jpg'),
      ahm('monkey-outside-dadis-place.jpg'),
      ahm('nun-outside-dadis-apartment.jpg'),
      // ahm('pigeons-in-flight-near-dannys.jpg'),
      // ahm('sunset-red-lights.jpg'),
      // ahm('janak-farmhouse.jpg'),
      // ahm('uber-rickshaw.jpg'),
      // ahm('under-the-neem-tree---processed---matte-print.jpg'), // duplicate of above (matte print variant)
      // ahm('white-bird-at-janak-farm.jpg'),
      // ahm('two-sets-of-three-navrangpura-street.jpg'),
      // ahm('crow-in-tree.jpg'),
    ],
  },
  {
    id: 'guatemala',
    name: 'Guatemala',
    lat: 14.6249,
    lng: -90.9660,
    places: { 'antigua': 'Antigua', 'atitlan': 'Lake Atitlán' },
    photos: [
      // Lake Atitlán
      // atl('ria.jpg'),
      // atl('rohan-1.jpg'),
      // atl('rohan-2.jpg'),
      atl('solo-man-rowboat.jpg'),
      atl('solo-boat.jpg'),
      // Antigua
      antigua('housing-complex-reflection.jpg'),
      antigua('housing-complex-volcano.jpg'),
      antigua('yellow-threshold-reflection.jpg'),
    ],
  },
  {
    id: 'maine',
    name: 'Maine',
    lat: 44.3386,
    lng: -68.2733,
    places: { 'acadia': 'Acadia National Park' },
    photos: [
      acadia('colors.jpg'),
      acadia('colors-4.jpg'),
      // acadia('colors-3.jpg'),
      // acadia('colors-2.jpg'),
    ],
  },
  {
    id: 'california',
    name: 'California',
    lat: 37.7749,
    lng: -122.4194,
    places: { 'sf': 'San Francisco', 'lah': 'Los Altos Hills', 'baylands': 'Palo Alto Baylands', 'hmb': 'Half Moon Bay', 'davenport': 'Davenport', 'santa-cruz': 'Santa Cruz', 'napa': 'Napa', 'yosemite': 'Yosemite', 'tahoe': 'Lake Tahoe' },
    photos: [
      // Davenport
      davenport('ethan.jpg'),
      davenport('ocean-structure.jpg'),
      davenport('rv-factory.jpg'),
      davenport('trees-ocean.jpg'),
      // Santa Cruz
      santaCruz('park-electricity-pole-landscape.jpg'),
      // San Francisco
      sf('ferry-building-interior.jpg'),
      // sf('fillmore-colorful-rooms.jpg'),
      // sf('chinatown-man-lurking.jpg'),
      // sf('japanese-tea-garden-bamboo.jpg'),
      // sf('japanese-tea-garden-koi-fish.jpg'),
      // sf('japanese-tea-garden-yellow-tree-by-bridge.jpg'),
      // sf('lafayette-park-caution-plants.jpg'),
      // sf('lafayette-park-ria-mihir.jpg'),
      // sf('lafayette-park-sunset.jpg'),
      // sf('orange-beige-movie-theater.jpg'),
      // sf('rohan-yerba-buena-park-1.jpg'),
      // Los Altos Hills
      lah('horse-stall.jpg'),
      lah('old-house-bathtub-virgin-mary.jpg'),
      lah('seesaw.jpg'),
      lah('modern-house-old-fence-lah.jpg'),
      // lah('blurry-tree.jpg'),
      // Palo Alto Baylands
      baylands('yellow-flowers-reflection.jpg'),
      // Los Altos Hills
      // lah('natasha-horse-byrne-preserve.jpg'),
      // San Francisco
      // sf('rohan-yerba-buena-park-2.jpg'),
      // sf('slanted-porta-potty.jpg'),
      // Los Altos Hills
      // lah('blurry-tree-and-signs.jpg'),
      // Yosemite
      yosemite('horse-by-stream.jpg'),
      // Los Altos Hills
      // lah('deer-byrne-preserve.jpg'),
      // lah('horse-amigo.jpg'),
      // lah('ishaan-byrne-preserve.jpg'),
      // lah('orange-flowers-byrne-preserve.jpg'),
      // lah('orange-tree-moss.jpg'),
      // Half Moon Bay
      // hmb('ocean-and-rocks.jpg'),
      // Los Altos Hills
      // lah('westwind-barn-long-exposure.jpg'),
      // Palo Alto Baylands
      // baylands('bird-structures.jpg'),
      // baylands('mummy-and-lu.jpg'),
      // baylands('mummy-wildflowers.jpg'),
      // baylands('yellow-wildflowers.jpg'),
      // baylands('yellow-wildflowers-bee.jpg'),
      // Half Moon Bay
      // hmb('pink-wildflowers-ocean.jpg'),
      // hmb('yellow-wildflowers.jpg'),
      // Davenport
      // davenport('factory-framed-by-trees.jpg'),
      // davenport('floating-tree.jpg'),
      // davenport('foam-and-moss-1.jpg'),
      // davenport('foam-and-moss-2.jpg'),
      // davenport('from-above.jpg'),
      // davenport('ishaan-radhika.jpg'),
      // davenport('ishaan-tree-frame.jpg'),
      // davenport('painted-tree.jpg'),
      // davenport('path.jpg'),
      // davenport('trees-structure-yellow-flowers-1.jpg'),
      // davenport('trees-structure-yellow-flowers-2.jpg'),
      // Lake Tahoe
      // tahoe('americas-best-beware-of-trains.jpg'),
      // Davenport
      // davenport('white-flower-trail.jpg'),
      // davenport('yellow-flowers.jpg'),
      // Napa
      // napa('larissa-ananya-natasha.jpg'),
      // napa('larissa-natasha-foy-napa.jpg'),
      // napa('natasha-foy-vineyard.jpg'),
      // Lake Tahoe
      // tahoe('americas-best-two-chairs.jpg'),
      // Yosemite
      // yosemite('pink-flowers.jpg'),
      // Lake Tahoe
      // tahoe('americas-best-snowy-playground-lake.jpg'),
      // Yosemite
      // yosemite('porsche.jpg'),
      // yosemite('ronit-ishaan-adam-ethan.jpg'),
      // yosemite('stream-and-mountain.jpg'),
      // yosemite('stream-blur-1.jpg'),
      // yosemite('stream-blur-2.jpg'),
      // yosemite('tree-trunk-and-yellow-flowers.jpg'),
    ],
  },
  {
    id: 'austria',
    name: 'Austria',
    lat: 47.6859,
    lng: 13.3522,
    places: { 'hallstatt': 'Hallstatt', 'salzburg': 'Salzburg' },
    photos: [
      // Hallstatt
      hallstatt('lake-town-mountains.jpg'),
      hallstatt('wooden-homes.jpg'),
      hallstatt('ducks-underwater-net.jpg'),
      hallstatt('alps-roofline.jpg'),
      // hallstatt('black-llama.jpg'),
      hallstatt('castle-across-the-lake.jpg'),
      // hallstatt('diving-board.jpg'),
      // hallstatt('ethan-rohan-top-of-mountain.jpg'),
      // hallstatt('rohan-top-of-mountain.jpg'),
      // hallstatt('tree-like-a-vine.jpg'),
      // Salzburg
      // salzburg('dusk-fortress-hohensalzburg.jpg'),
      // salzburg('green-and-pink-pastel-buildings.jpg'),
      // salzburg('hotel-clock-tower.jpg'),
    ],
  },
  {
    id: 'new-york',
    name: 'New York',
    lat: 40.7128,
    lng: -74.0060,
    places: { 'nyc': 'New York, NY' },
    photos: [
      nyc('tribeca-bhav-double-hockey-sticks.jpg'),
      // nyc('dumbo-nana-raj-nani-indian-food.jpg'),
      nyc('dumbo-nani-in-red.jpg'),
      nyc('dumbo-nani-nana-brooklyn-bridge.jpg'),
    ],
  },
  {
    id: 'pennsylvania',
    name: 'Pennsylvania',
    lat: 40.4406,
    lng: -79.9959,
    places: { 'pittsburgh': 'Pittsburgh', 'villanova': 'Villanova', 'pa-farm': 'Central Pennsylvania' },
    photos: [
      // Pittsburgh
      pittsburgh('cathedral-mansions-entrance.jpg'),
      pittsburgh('yellow-flowers-on-beeler-street.jpg'),
      // Villanova
      villanova('indoor-outdoor.jpg'),
      // Pittsburgh
      pittsburgh('butterjoint-low-light.jpg'),
      // pittsburgh('ashwin-boonseek.jpg'),
      pittsburgh('orange-green-contrast-tepper-reflection.jpg'),
      // Villanova
      villanova('trees.jpg'),
      // Pittsburgh
      pittsburgh('church-ethan-lucy.jpg'),
      pittsburgh('tepper-lower-level-exterior.jpg'),
      pittsburgh('three-rivers-point-arch.jpg'),
      pittsburgh('tepper-quad-stone-orange-tape.jpg'),
      pittsburgh('clyde-street-dusk-light.jpg'),
      // Central Pennsylvania
      paFarm('farmhouse.jpg'),
      // Pittsburgh
      pittsburgh('mother-son-outside-uc.jpg'),
      pittsburgh('ethan-in-shower-headon.jpg'),
      // pittsburgh('beeler-tlee-mirror-dusk-1.jpg'),
      // pittsburgh('beeler-tlee-mirror-dusk-2.jpg'),
      // pittsburgh('bhav-crossing-beeler-1.jpg'),
      // pittsburgh('bhav-crossing-beeler-2.jpg'),
      // pittsburgh('bhav-heel-click-1.jpg'),
      // pittsburgh('bhav-heel-click-2.jpg'),
      // pittsburgh('bhav-manel-working-upstairs.jpg'),
      // pittsburgh('bhav-sanch-manel-beeler.jpg'),
      // pittsburgh('bhav-thrift-store.jpg'),
      // pittsburgh('bhav-uc-staircase.jpg'),
      // pittsburgh('blue-bus-ahmed-jackson-ishan-1.jpg'),
      // pittsburgh('blue-bus-ahmed-jackson-ishan-2.jpg'),
      pittsburgh('carter-studying-beeler.jpg'),
      // pittsburgh('carter-studying-dusk-1.jpg'),
      // pittsburgh('carter-studying-dusk-2.jpg'),
      // pittsburgh('cathedral-mansions-windowsill.jpg'),
      pittsburgh('bhav-working-upstairs.jpg'),
      // pittsburgh('ethan-in-shower-full-body.jpg'),
      // pittsburgh('hannah-anya-thrift-store.jpg'),
      // pittsburgh('hannah-thrift-store.jpg'),
      // pittsburgh('house-5218-5-foil.jpg'),
      // pittsburgh('house-blue-and-red.jpg'),
      // pittsburgh('ishan-crossing-biker.jpg'),
      // pittsburgh('jackson-danny-halloween-laughing.jpg'),
      // pittsburgh('jackson-fall-1.jpg'),
      // pittsburgh('jackson-fall-2.jpg'),
      // pittsburgh('jackson-halloween-laughing.jpg'),
      // pittsburgh('jacob-ahmed-ishan-danny.jpg'),
      // pittsburgh('jacob-jackson-manel-anya-ishan-tlee.jpg'),
      // pittsburgh('manel-anya-thrift-store.jpg'),
      // pittsburgh('manel-tlee-embrace.jpg'),
      // pittsburgh('manel-tlee-ishan-jackson-bhav-thrift-store-1.jpg'),
      // pittsburgh('manel-tlee-ishan-jackson-bhav-thrift-store-2.jpg'),
      // pittsburgh('manel-tlee-ishan-jackson-bhav-thrift-store-3.jpg'),
      // pittsburgh('southside-carter-hannah-1.jpg'),
      // pittsburgh('southside-carter-hannah-2.jpg'),
      // pittsburgh('southside-gwagon.jpg'),
      // pittsburgh('southside-manel-1.jpg'),
      // pittsburgh('southside-manel-2.jpg'),
      // pittsburgh('southside-manel-3.jpg'),
      // pittsburgh('southside-manel-anya.jpg'),
      // pittsburgh('tepper-lower-lot.jpg'),
      // pittsburgh('three-rivers-bridge-road-sign.jpg'),
      pittsburgh('pillars-of-gates-and-stop-sign.jpg'),
      pittsburgh('dusk-on-beeler.jpg'),
      pittsburgh('blue-light-exp-chair-and-rick.jpg'),
      // pittsburgh('orange-tree-cmu-volleyball-court.jpg'),
      // pittsburgh('three-rivers-point-bridge.jpg'),
      // pittsburgh('three-rivers-point-bridge-reflection.jpg'),
      // pittsburgh('tlee-bhav-manel-danny.jpg'),
      // pittsburgh('tlee-demonic.jpg'),
      // pittsburgh('tlee-ishan.jpg'),
      // pittsburgh('tree-by-cmu-soccer-field-1-photo-response.jpg'),
      // pittsburgh('tree-by-cmu-soccer-field-2-photo-response.jpg'),
      // pittsburgh('tree-by-cmu-soccer-field-3-photo-response.jpg'),
      // pittsburgh('two-orange-jumpsuits-1.jpg'),
      // pittsburgh('two-orange-jumpsuits-2.jpg'),
      // Villanova
      // villanova('ac-outside-lab.jpg'),
      // villanova('white-flowers-fence.jpg'),
      // Central Pennsylvania
      // paFarm('fam-at-farm.jpg'),
    ],
  },
].filter((loc) => loc.photos.length > 0);
