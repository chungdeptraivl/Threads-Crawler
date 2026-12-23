import { ProductForm } from '@/components/product-form';
import { getPosts } from '@/lib/server/sheets';

export default async function NewProductPage() {
  const posts = await getPosts();
  const categories = [...new Set(posts.map((p) => p.content?.category).filter((c): c is string => Boolean(c)))].sort();
  return <ProductForm categories={categories} />;
}
