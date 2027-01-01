// One sentence about each preset route, shown on the start card. Facts only, taken from the route briefs in
// docs/art/; the numbers (distance, climbing, hills) are computed from the route, not written here.

export const ROUTE_BLURBS: Record<string, string> = {
  grossglockner: "Austria's High Alpine Road climbs from the Pinzgau valley through the Hohe Tauern to the Hochtor, with the Großglockner and the Pasterze glacier on the way.",
  gaisberg: "Salzburg's home mountain: a steady forest road from Koppl to the summit, where riders round the roundabout and come back down.",
  'kitzbueheler-horn': 'From the streets of Kitzbühel the toll road climbs through spruce forest to the open pasture and the Alpenhaus under the ORF transmitter.',
  'alpe-dhuez': "The Tour de France's twenty-one numbered hairpins up to the ski resort, one corner after another.",
  stelvio: "The Stelvio Pass in South Tyrol, a ribbon of switchbacks climbing 1,855 m to the highest paved pass in the Eastern Alps.",
  ventoux: "The Giant of Provence from Bédoin: forest at first, then the bare white limestone of the summit and its weather station.",
  wachau: "Along the Danube through the Wachau, Austria's terraced vineyard and apricot valley, almost flat all the way.",
  'neusiedler-see': 'The flat steppe shore of Lake Neusiedl on the Hungarian border, reed beds and vineyards under a wide sky.',
  wolfgangsee: 'Lakeside from St. Gilgen to the church and market square of St. Wolfgang, with the Salzkammergut mountains over the water.',
  formentor: "Mallorca's northernmost cape: a road cut into the cliffs from Port de Pollença over two ridges to the Formentor lighthouse.",
  'sa-calobra': 'A single-lane road hung above the Mediterranean from the port, tied into the 270° loop of the Nus de sa Corbata, up to the Coll dels Reis.',
  'central-park': "One lap of Central Park's drive in Manhattan, with a single real hill, Harlem Hill, in the north-west corner.",
  sydney: 'Bondi Beach, the headlands south to Coogee, and back through Centennial Park and Oxford Street.',
  'vienna-ring': "Round Vienna's Ringstraße past the Opera, Hofburg, Parliament and Rathaus, with the trams alongside.",
};

/** A route with no blurb of its own (a GPX or a built route) gets a plain sentence from its numbers. */
export function fallbackBlurb(category: string, loop: boolean): string {
  if (loop) return 'A loop: ride it as many times as you like.';
  if (category === 'climb') return 'A climb to the top; turn round there and ride back down.';
  if (category === 'flat') return 'A flat road to the far end; turn round there and ride back.';
  return 'Up and down to the far end; turn round there and ride back.';
}
