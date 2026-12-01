/**
 * The demo world the seed creates on a fresh database. Inputs are the public API's input shapes
 * (`ListingInput`, `RequestInput` without images); the seed validates them with the contract
 * schemas and creates them through the application services. Keys (`key`) are only for wiring
 * conversations below; records are matched again by owner + title, so re-running adds nothing.
 */
import type { Category, Condition, ExchangeType } from '@karketplace/contracts';

export interface DemoUser {
	key: 'admin' | 'alice' | 'bob' | 'dana';
	email: string;
	displayName: string;
	admin?: boolean;
}

export const DEMO_USERS: readonly DemoUser[] = [
	{ key: 'admin', email: 'demo-admin@kaist.ac.kr', displayName: 'Karketplace Admin', admin: true },
	{ key: 'alice', email: 'demo-alice@kaist.ac.kr', displayName: 'Alice Kim' },
	{ key: 'bob', email: 'demo-bob@kaist.ac.kr', displayName: 'Bob Lee' },
	{ key: 'dana', email: 'demo-dana@kaist.ac.kr', displayName: 'Dana Park' }
];

export interface DemoListing {
	key: string;
	owner: DemoUser['key'];
	title: string;
	category: Category;
	description: string;
	condition: Condition;
	exchangeType: ExchangeType;
	price: number | null;
	/** Number of placeholder photos. */
	photos: number;
}

export const DEMO_LISTINGS: readonly DemoListing[] = [
	{
		key: 'lamp',
		owner: 'alice',
		title: 'LED desk lamp with USB port',
		category: 'ELECTRONICS',
		description: 'Three brightness levels and a USB charging port. Works perfectly.',
		condition: 'LIKE_NEW',
		exchangeType: 'SALE',
		price: 12000,
		photos: 2
	},
	{
		key: 'fridge',
		owner: 'alice',
		title: 'Mini fridge, 45 L',
		category: 'DORM_ESSENTIALS',
		description: 'Quiet, fits under a dorm desk. Pick up at Areum Hall.',
		condition: 'USED',
		exchangeType: 'SALE',
		price: 60000,
		photos: 2
	},
	{
		key: 'calculus',
		owner: 'alice',
		title: 'Calculus: Early Transcendentals, 8th ed.',
		category: 'BOOKS',
		description: 'Some pencil notes in chapters 2–4, otherwise clean. Used for MAS101.',
		condition: 'USED',
		exchangeType: 'GIVEAWAY',
		price: null,
		photos: 1
	},
	{
		key: 'notebooks',
		owner: 'alice',
		title: 'Grid notebooks, pack of five',
		category: 'STATIONERY',
		description: 'Unopened pack, A5 dot-grid. Bought too many.',
		condition: 'NEW',
		exchangeType: 'SALE',
		price: 5000,
		photos: 1
	},
	{
		key: 'chair',
		owner: 'bob',
		title: 'Ergonomic desk chair',
		category: 'FURNITURE',
		description: 'Adjustable height and lumbar support. Small scuff on one armrest.',
		condition: 'USED',
		exchangeType: 'SALE',
		price: 30000,
		photos: 2
	},
	{
		key: 'keyboard',
		owner: 'bob',
		title: 'Mechanical keyboard, brown switches',
		category: 'ELECTRONICS',
		description: 'Tenkeyless, USB-C, all keycaps included.',
		condition: 'LIKE_NEW',
		exchangeType: 'SALE',
		price: 45000,
		photos: 2
	},
	{
		key: 'physics',
		owner: 'bob',
		title: 'University Physics, Volume 1',
		category: 'BOOKS',
		description: 'Highlighted in a few chapters. Good for PH141.',
		condition: 'USED',
		exchangeType: 'SALE',
		price: 15000,
		photos: 1
	},
	{
		key: 'labcoat',
		owner: 'bob',
		title: 'Lab coat, size M',
		category: 'OTHER',
		description: 'Worn for one semester of general chemistry lab.',
		condition: 'USED',
		exchangeType: 'GIVEAWAY',
		price: null,
		photos: 1
	},
	{
		key: 'desk',
		owner: 'dana',
		title: 'Foldable study desk',
		category: 'FURNITURE',
		description: 'Folds flat for storage. 100 × 50 cm.',
		condition: 'LIKE_NEW',
		exchangeType: 'SALE',
		price: 20000,
		photos: 2
	},
	{
		key: 'whiteboard',
		owner: 'dana',
		title: 'Mini whiteboard with markers',
		category: 'STATIONERY',
		description: 'A3 whiteboard plus four markers and an eraser.',
		condition: 'USED',
		exchangeType: 'GIVEAWAY',
		price: null,
		photos: 1
	},
	{
		key: 'kettle',
		owner: 'dana',
		title: 'Electric kettle, 1 L',
		category: 'DORM_ESSENTIALS',
		description: 'Boils fast, auto shut-off.',
		condition: 'USED',
		exchangeType: 'SALE',
		price: 8000,
		photos: 1
	}
];

export interface DemoRequest {
	key: string;
	requester: DemoUser['key'];
	title: string | null;
	description: string;
	category: Category | null;
	maxPrice: number | null;
	desiredCondition: Condition | null;
	/** Days from today (Korea) for the deadline, or none. */
	deadlineInDays: number | null;
}

export const DEMO_REQUESTS: readonly DemoRequest[] = [
	{
		key: 'monitor',
		requester: 'alice',
		title: '27-inch monitor',
		description: 'Looking for a 27-inch monitor for my dorm desk. HDMI input needed.',
		category: 'ELECTRONICS',
		maxPrice: 100000,
		desiredCondition: 'USED',
		deadlineInDays: 30
	},
	{
		key: 'clrs',
		requester: 'bob',
		title: 'Introduction to Algorithms (CLRS)',
		description: 'Any edition from the 3rd onward. Notes and highlights are okay.',
		category: 'BOOKS',
		maxPrice: 30000,
		desiredCondition: null,
		deadlineInDays: 14
	},
	{
		key: 'duvet',
		requester: 'dana',
		title: 'Winter duvet',
		description: 'Single-size duvet for the winter. Clean, please.',
		category: 'DORM_ESSENTIALS',
		maxPrice: 20000,
		desiredCondition: 'LIKE_NEW',
		deadlineInDays: null
	},
	{
		key: 'graph-paper',
		requester: 'bob',
		title: null,
		description: 'Two or three A4 graph paper pads for a design class.',
		category: 'STATIONERY',
		maxPrice: 0,
		desiredCondition: null,
		deadlineInDays: 7
	}
];

/** A listing conversation: `from` opens it on `listing` and the messages alternate from them. */
export interface DemoListingChat {
	from: DemoUser['key'];
	listing: string;
	messages: readonly string[];
}

export const DEMO_LISTING_CHATS: readonly DemoListingChat[] = [
	{
		from: 'bob',
		listing: 'lamp',
		messages: [
			'Hi! Is the desk lamp still available?',
			'Yes, it is. I can meet near the library this week.',
			'Great, would Thursday evening work?'
		]
	},
	{
		from: 'dana',
		listing: 'chair',
		messages: ['Hello, could you hold the chair until Friday?']
	}
];

/** A Request Response: `from` answers `request` with the first message. */
export interface DemoRequestResponse {
	from: DemoUser['key'];
	request: string;
	message: string;
}

export const DEMO_REQUEST_RESPONSES: readonly DemoRequestResponse[] = [
	{
		from: 'alice',
		request: 'clrs',
		message: 'I have the 3rd edition with a few notes in the margins. Interested?'
	}
];
