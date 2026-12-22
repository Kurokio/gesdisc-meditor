# Remove extra non-Spase xml tags, move xml headers to proper location, and escape any '&' chars

# Step 1: Remove extra non-Spase xml tags so can parse as XML
# need to remove:
    # <_id>69d9433471a1c15cb3411b03</_id>
    # ...
    # <SPASE_ID>spase://NASA/NumericalData/MMS/4/HotPlasmaCompositionAnalyzer/Burst/Level2/Ion/PT0.625S</SPASE_ID>
    # <x-meditor>
        #<model>NASA - NumericalData</model>
        #<modifiedOn>2026-04-10T18:36:36.501Z</modifiedOn>
        #<modifiedBy>zboquet</modifiedBy>
        #<states>
            #<source>Init</source>
            #<target>Draft</target>
            #<modifiedOn>2026-04-10T18:36:36.501Z</modifiedOn>
        #</states>
        #<publishedTo/>
    #</x-meditor>
import re

def main(unorderedXML:str):
    with open(unorderedXML, 'r') as f:
        content = f.read()

    # Removes the extra mEditor tags and everything in between across multiple lines
    cleaned_content = re.sub(r'<_id>.*?</_id>\s*', '', content, flags=re.DOTALL)
    cleaned_content = re.sub(r'<SPASE_ID>.*?</SPASE_ID>\s*', '', cleaned_content, flags=re.DOTALL)
    cleaned_content = re.sub(r'<x-meditor>.*?</x-meditor>\s*', '', cleaned_content, flags=re.DOTALL)

    # 1. Capture the contents of the ns tags you want to move
    # only xmlns is required
    tag_data = re.search(r'<xmlns>(.*?)</xmlns>', cleaned_content).group(1)
    if (tag_data2 := re.search(r'<xmlns:xsi>(.*?)</xmlns:xsi>', cleaned_content)):
        tag_data2 = tag_data2.group(1)
    if (tag_data3 := re.search(r'<xsi:schemaLocation>(.*?)</xsi:schemaLocation>', cleaned_content)):
        tag_data3 = tag_data3.group(1)

    # 2. Delete the old elt tags
    cleaned_content = re.sub(r'<xmlns>.*?</xmlns>\s*', '', cleaned_content)
    cleaned_content = re.sub(r'<xmlns:xsi>.*?</xmlns:xsi>\s*', '', cleaned_content)
    cleaned_content = re.sub(r'<xsi:schemaLocation>.*?</xsi:schemaLocation>\s*', '', cleaned_content)

    # 3. Add that data as attributes to main Spase tag
    if tag_data2 and tag_data3:
        cleaned_content = re.sub(r'<Spase', f'<Spase xmlns="{tag_data}" xmlns:xsi="{tag_data2}" xsi:schemaLocation="{tag_data3}"', cleaned_content)
    elif tag_data2:
        cleaned_content = re.sub(r'<Spase', f'<Spase xmlns="{tag_data}" xmlns:xsi="{tag_data2}"', cleaned_content)
    elif tag_data3:
        cleaned_content = re.sub(r'<Spase', f'<Spase xmlns="{tag_data}" xsi:schemaLocation="{tag_data3}"', cleaned_content)
    else:
        cleaned_content = re.sub(r'<Spase', f'<Spase xmlns="{tag_data}"', cleaned_content)

    with open('../xmlConverter/cleanedXML.xml', 'w') as f:
        f.write(cleaned_content)

    # Step 2: Escape any '&' chars in the XML file
    # need to be careful that it only replaces '&' that are not part of an existing entity (like &amp; or &lt;)
    with open('../xmlConverter/cleanedXML.xml', 'r') as f:
        content = f.read()
    content = re.sub(r'(?<!&)&(?!(?:amp|lt|gt|quot|apos|#[0-9]+|#x[0-9a-fA-F]+);)', r'&amp;', content)

    with open('../xmlConverter/cleanedXML.xml', 'w') as f:
        f.write(content)

# allow CL input
if __name__ == "__main__":
    from sys import argv

    # example command: `venv/bin/python correctXML.py /usr/src/app/initialXML.xml`
    main(argv[1])