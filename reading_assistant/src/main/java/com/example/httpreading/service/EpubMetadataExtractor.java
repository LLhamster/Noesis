package com.example.httpreading.service;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.Enumeration;
import java.util.Locale;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.parser.Parser;

/**
 * 轻量级 EPUB 元数据与封面提取器（直接读取 container.xml 与 OPF，无需解析整本章节）。
 */
public final class EpubMetadataExtractor {

    private EpubMetadataExtractor() {}

    public static ExtractedMetadata extract(Path epubPath) {
        if (epubPath == null) {
            return ExtractedMetadata.empty();
        }
        try (ZipFile zip = new ZipFile(epubPath.toFile(), StandardCharsets.UTF_8)) {
            String opfPath = findOpfPath(zip);
            if (opfPath == null) {
                return ExtractedMetadata.empty();
            }
            ZipEntry opfEntry = findEntry(zip, opfPath);
            if (opfEntry == null) {
                return ExtractedMetadata.empty();
            }
            String opfXml = readString(zip, opfEntry);
            Document doc = Jsoup.parse(opfXml, "", Parser.xmlParser());

            String title = firstNonBlankText(doc, "dc|title, title");
            String author = firstNonBlankText(doc, "dc|creator, creator");

            String coverHref = findCoverHref(doc);
            byte[] coverBytes = null;
            String coverExtension = null;
            String coverMediaType = null;

            if (coverHref != null) {
                String resolvedCoverPath = resolveRelativePath(opfPath, coverHref);
                ZipEntry coverEntry = findEntry(zip, resolvedCoverPath);
                if (coverEntry != null) {
                    coverBytes = readBytes(zip, coverEntry);
                    coverExtension = detectImageExtension(resolvedCoverPath);
                    coverMediaType = mediaTypeForExtension(coverExtension);
                }
            }

            return new ExtractedMetadata(title, author, coverBytes, coverExtension, coverMediaType);
        } catch (IOException e) {
            return ExtractedMetadata.empty();
        }
    }

    private static String findOpfPath(ZipFile zip) throws IOException {
        ZipEntry container = findEntry(zip, "META-INF/container.xml");
        if (container != null) {
            Document doc = Jsoup.parse(readString(zip, container), "", Parser.xmlParser());
            Element rootfile = doc.selectFirst("rootfile[full-path]");
            if (rootfile != null) {
                String path = rootfile.attr("full-path").trim();
                if (!path.isEmpty()) {
                    return path;
                }
            }
        }
        Enumeration<? extends ZipEntry> entries = zip.entries();
        while (entries.hasMoreElements()) {
            ZipEntry entry = entries.nextElement();
            if (!entry.isDirectory() && entry.getName().toLowerCase(Locale.ROOT).endsWith(".opf")) {
                return entry.getName();
            }
        }
        return null;
    }

    private static String findCoverHref(Document doc) {
        // 1. EPUB 3: <item properties="cover-image" href="..." />
        for (Element item : doc.select("manifest > item[properties]")) {
            String props = item.attr("properties").toLowerCase(Locale.ROOT);
            if (props.contains("cover-image")) {
                String href = item.attr("href").trim();
                if (!href.isEmpty()) {
                    return href;
                }
            }
        }
        // 2. EPUB 2: <meta name="cover" content="cover-id" />
        Element coverMeta = doc.selectFirst("metadata > meta[name=cover]");
        if (coverMeta != null) {
            String coverId = coverMeta.attr("content").trim();
            if (!coverId.isEmpty()) {
                for (Element item : doc.select("manifest > item")) {
                    if (coverId.equals(item.attr("id").trim())
                            && item.attr("media-type").toLowerCase(Locale.ROOT).startsWith("image/")) {
                        String href = item.attr("href").trim();
                        if (!href.isEmpty()) {
                            return href;
                        }
                    }
                }
            }
        }
        // 3. Fallback: manifest image item with "cover" in id or href
        for (Element item : doc.select("manifest > item")) {
            String mediaType = item.attr("media-type").toLowerCase(Locale.ROOT);
            if (!mediaType.startsWith("image/")) {
                continue;
            }
            String id = item.attr("id").toLowerCase(Locale.ROOT);
            String href = item.attr("href").trim();
            if (id.contains("cover") || href.toLowerCase(Locale.ROOT).contains("cover")) {
                if (!href.isEmpty()) {
                    return href;
                }
            }
        }
        return null;
    }

    private static ZipEntry findEntry(ZipFile zip, String path) {
        ZipEntry direct = zip.getEntry(path);
        if (direct != null) {
            return direct;
        }
        String normalized = path.startsWith("/") ? path.substring(1) : path;
        direct = zip.getEntry(normalized);
        if (direct != null) {
            return direct;
        }
        Enumeration<? extends ZipEntry> entries = zip.entries();
        while (entries.hasMoreElements()) {
            ZipEntry entry = entries.nextElement();
            if (entry.getName().equalsIgnoreCase(normalized)) {
                return entry;
            }
        }
        return null;
    }

    private static String resolveRelativePath(String baseFilePath, String href) {
        String cleanHref = href;
        int q = cleanHref.indexOf('?');
        if (q >= 0) cleanHref = cleanHref.substring(0, q);
        int hash = cleanHref.indexOf('#');
        if (hash >= 0) cleanHref = cleanHref.substring(0, hash);
        if (cleanHref.startsWith("/")) {
            return cleanHref.substring(1);
        }
        int slash = baseFilePath.lastIndexOf('/');
        if (slash < 0) {
            return cleanHref;
        }
        String dir = baseFilePath.substring(0, slash + 1);
        Path normalized = Path.of(dir + cleanHref).normalize();
        return normalized.toString().replace('\\', '/');
    }

    private static String firstNonBlankText(Document doc, String cssQuery) {
        for (Element el : doc.select(cssQuery)) {
            String text = el.text().trim();
            if (!text.isEmpty()) {
                return text;
            }
        }
        return null;
    }

    private static String readString(ZipFile zip, ZipEntry entry) throws IOException {
        try (InputStream in = zip.getInputStream(entry)) {
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    private static byte[] readBytes(ZipFile zip, ZipEntry entry) throws IOException {
        try (InputStream in = zip.getInputStream(entry)) {
            return in.readAllBytes();
        }
    }

    private static String detectImageExtension(String path) {
        String lower = path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".png")) return ".png";
        if (lower.endsWith(".webp")) return ".webp";
        if (lower.endsWith(".gif")) return ".gif";
        return ".jpg";
    }

    private static String mediaTypeForExtension(String ext) {
        return switch (ext) {
            case ".png" -> "image/png";
            case ".webp" -> "image/webp";
            case ".gif" -> "image/gif";
            default -> "image/jpeg";
        };
    }

    public record ExtractedMetadata(
            String title,
            String author,
            byte[] coverBytes,
            String coverExtension,
            String coverMediaType) {
        static ExtractedMetadata empty() {
            return new ExtractedMetadata(null, null, null, null, null);
        }
    }
}
