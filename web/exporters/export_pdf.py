"""PDF export. Renders the HTML export to PDF with WeasyPrint (pure-Python
rendering, no Office needed). The @page rules in the HTML CSS supply Letter
sizing and page numbers."""


class PdfUnavailable(RuntimeError):
    pass


def html_to_pdf(html_str):
    try:
        from weasyprint import HTML
    except Exception as e:  # import or native-lib failure
        raise PdfUnavailable(
            "PDF export needs WeasyPrint. Install it with 'pip install weasyprint' "
            "(plus its system libraries: cairo, pango, gdk-pixbuf). Original error: %s" % e)
    return HTML(string=html_str).write_pdf()
