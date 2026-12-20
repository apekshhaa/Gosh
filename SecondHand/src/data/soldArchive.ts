import type { Product } from '../types';

const archiveEntries: Array<{
  image: string;
  title: string;
  sellerName: string;
  subcategory: string;
  price: number;
}> = [
  { image: '/sold-items/sold-item-01.png', title: 'Sold Archive Piece', sellerName: 'Jahnavi', subcategory: 'Clothing', price: 499 },
  { image: '/sold-items/sold-item-02.png', title: 'Sold Archive Piece', sellerName: 'Kshama', subcategory: 'Clothing', price: 350 },
  { image: '/sold-items/sold-item-03.png', title: 'Sold Archive Piece', sellerName: 'Kshama', subcategory: 'Clothing', price: 400 },
  { image: '/sold-items/sold-item-04.png', title: 'Sold Archive Piece', sellerName: 'Kshama', subcategory: 'Clothing', price: 450 },
  { image: '/sold-items/sold-item-05.png', title: 'Sold Archive Piece', sellerName: 'Kshama', subcategory: 'Clothing', price: 450 },
  { image: '/sold-items/sold-item-06.png', title: 'Sold Archive Piece', sellerName: 'Shreya', subcategory: 'Clothing', price: 499 },
  { image: '/sold-items/sold-item-07.png', title: 'Sold Archive Piece', sellerName: 'Shreya', subcategory: 'Clothing', price: 550 },
  { image: '/sold-items/sold-item-08.png', title: 'Sold Archive Piece', sellerName: 'Shreya', subcategory: 'Clothing', price: 399 },
  { image: '/sold-items/sold-item-09.png', title: 'Burgundy Lace Dress Flat Lay', sellerName: 'Shreya', subcategory: 'Dresses', price: 650 },
  { image: '/sold-items/sold-item-10.png', title: 'Sold Archive Piece', sellerName: 'Shreya', subcategory: 'Clothing', price: 499 },
  { image: '/sold-items/sold-item-11.png', title: 'Coat', sellerName: 'Alisha', subcategory: 'Outerwear', price: 899 },
  { image: '/sold-items/sold-item-12.png', title: 'Colorful Ruched Marble-Print Tube Top', sellerName: 'Alisha', subcategory: 'Tops', price: 450 },
  { image: '/sold-items/sold-item-13.png', title: 'Sold Archive Piece', sellerName: 'Alisha', subcategory: 'Clothing', price: 499 },
  { image: '/sold-items/sold-item-14.png', title: 'Sold Archive Piece', sellerName: 'Varsha', subcategory: 'Clothing', price: 499 },
  { image: '/sold-items/sold-item-15.png', title: 'Dress 1', sellerName: 'Varsha', subcategory: 'Dresses', price: 599 },
  { image: '/sold-items/sold-item-16.png', title: 'Dress 2', sellerName: 'Varsha', subcategory: 'Dresses', price: 599 },
  { image: '/sold-items/sold-item-17.png', title: 'Dress 3', sellerName: 'Varsha', subcategory: 'Dresses', price: 599 },
  { image: '/sold-items/sold-item-18.png', title: 'Dress 4', sellerName: 'Varsha', subcategory: 'Dresses', price: 599 },
  { image: '/sold-items/sold-item-19.png', title: 'Dress 6', sellerName: 'Varsha', subcategory: 'Dresses', price: 799 },
  { image: '/sold-items/sold-item-20.png', title: 'Sold Archive Piece', sellerName: 'Vanshika', subcategory: 'Clothing', price: 499 },
  { image: '/sold-items/sold-item-21.png', title: 'Floral Green Botanical Blouse Flat Lay', sellerName: 'Vanshika', subcategory: 'Tops', price: 550 },
  { image: '/sold-items/sold-item-22.png', title: 'Kurti 4', sellerName: 'Ashrifha', subcategory: 'Kurtas', price: 350 },
  { image: '/sold-items/sold-item-23.png', title: 'Kurti 5', sellerName: 'Ashrifha', subcategory: 'Kurtas', price: 350 },
  { image: '/sold-items/sold-item-24.png', title: 'Lavender Crochet Sweater on Stone', sellerName: 'Ashrifha', subcategory: 'Tops', price: 799 },
  { image: '/sold-items/sold-item-25.png', title: 'Neatly Arranged Blue Paisley Skirt', sellerName: 'Ashrifha', subcategory: 'Skirts', price: 450 },
  { image: '/sold-items/sold-item-26.png', title: 'Polka Dot Maxi Skirt on Granite', sellerName: 'Ashrifha', subcategory: 'Skirts', price: 500 },
  { image: '/sold-items/sold-item-27.png', title: 'Purple Dress', sellerName: 'Ashrifha', subcategory: 'Dresses', price: 550 },
  { image: '/sold-items/sold-item-28.png', title: 'Shirt', sellerName: 'Ashrifha', subcategory: 'Shirts', price: 350 },
  { image: '/sold-items/sold-item-29.png', title: 'Top 1', sellerName: 'Zayana', subcategory: 'Tops', price: 299 },
  { image: '/sold-items/sold-item-30.png', title: 'Top 10', sellerName: 'Zayana', subcategory: 'Tops', price: 350 },
  { image: '/sold-items/sold-item-31.png', title: 'Top 4', sellerName: 'Zayana', subcategory: 'Tops', price: 350 },
  { image: '/sold-items/sold-item-32.png', title: 'Top 5', sellerName: 'Zayana', subcategory: 'Tops', price: 450 },
  { image: '/sold-items/sold-item-33.png', title: 'Top 6', sellerName: 'Pooja', subcategory: 'Tops', price: 350 },
  { image: '/sold-items/sold-item-34.png', title: 'Top 8', sellerName: 'Pooja', subcategory: 'Tops', price: 350 },
  { image: '/sold-items/sold-item-35.jpeg', title: 'Sold Archive Piece', sellerName: 'Pooja', subcategory: 'Clothing', price: 499 },
  { image: '/sold-items/sold-item-36.jpeg', title: 'Sold Archive Piece', sellerName: 'Pooja', subcategory: 'Clothing', price: 499 },
  { image: '/sold-items/sold-item-37.jpeg', title: 'Sold Archive Piece', sellerName: 'Pooja', subcategory: 'Clothing', price: 499 },
];

export const soldArchive: readonly Product[] = archiveEntries.map((entry, index) => {
  const image = entry.image;
  return {
    id: `sold-archive-${String(index + 1).padStart(2, '0')}`,
    title: entry.title,
    brand: '',
    sellerId: `sold-archive-${entry.sellerName.toLowerCase()}`,
    sellerDisplayName: entry.sellerName,
    price: entry.price,
    image,
    images: [image],
    category: 'womens',
    subcategory: entry.subcategory,
    size: 'Unspecified',
    sizeLabel: 'Unspecified',
    filterSize: 'Unspecified',
    condition: 'Previously sold',
    material: '',
    description: 'Previously sold GOSH piece, shown for reference only and not available for purchase.',
    measurements: '',
    shipping: '',
    isCompletedArchive: true,
    isSoldOut: true,
    status: 'sold',
    stock: 0,
  };
});
