import type { HydratedDocument } from 'mongoose';
import { Theatre } from '../../../modules/movies/models/theatre.model.js';
import { Screen } from '../../../modules/movies/models/screen.model.js';
import type { ITheatre, IScreen, RefId } from '../../../interfaces/models.interface.js';
import { theatresData, generateLayout } from '../data/theatres.data.js';
import { log, toTag } from '../helpers.js';

export type TheatreDoc = HydratedDocument<ITheatre>;
export type ScreenDoc  = HydratedDocument<IScreen>;

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const theatreImage = (name: string) => `https://picsum.photos/seed/${slug(name)}-theatre/1200/800`;
const theatreBackdrop = (name: string) => `https://picsum.photos/seed/${slug(name)}-backdrop/1920/1080`;

export const seedTheatresAndScreens = async (
  ownerId: RefId,
): Promise<{ theatres: TheatreDoc[]; screens: ScreenDoc[] }> => {
  log('🏛️', 'Seeding theatres and screens...');
  // Two batched inserts instead of one round trip per theatre and per screen
  // (120 sequential writes took seconds locally and minutes against a remote DB).
  const theatres = (await Theatre.insertMany(theatresData.map((t) => ({
    name: t.name,
    city: t.city,
    address: t.address,
    ownerId,
    location: t.location,
    amenities: t.amenities,
    imageUrl: theatreImage(t.name),
    backdropUrl: theatreBackdrop(t.name),
    tags: [toTag(t.name), toTag(t.city), ...t.amenities.map(toTag)],
  })))) as unknown as TheatreDoc[];

  const screenRows = theatresData.flatMap((t, i) => t.screens.map((s) => {
    const layout = generateLayout(s.type, s.rows, s.cols);
    const totalCapacity = layout.reduce((sum, item) => {
      if (item.type !== 'row' || !item.columns) return sum;
      return sum + item.columns.filter((c) => c.type === 'seat').length;
    }, 0);
    return { name: s.name, theatreId: theatres[i]!._id.toString(), layout, totalCapacity };
  }));
  const screens = (await Screen.insertMany(screenRows)) as unknown as ScreenDoc[];

  log('✅', `${theatres.length} theatres and ${screens.length} screens seeded`);
  return { theatres, screens };
};
