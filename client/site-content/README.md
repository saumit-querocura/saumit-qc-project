# Agram public guides

Edit `articles.mjs` to add or revise a guide. Each article needs a unique URL slug, a specific summary, an explicit publication date and an `updated` date that changes only when the article changes. Use practical content that matches the product and avoid claims about features that are only planned.

`npm run build --prefix client` generates the crawlable HTML in `client/public/blog/`, the guide index at `client/public/blog.html`, and `client/public/sitemap.xml` before Vite builds the site. Commit generated pages with the source so the deployed content can be reviewed. The article, metadata, breadcrumbs and sitemap all come from the same record.

Run `node --test client/tests/seo.test.mjs` after editing content. The site browser workflow checks the guide layout at phone and desktop widths.
