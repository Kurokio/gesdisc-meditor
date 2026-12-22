import xmlschema, os
from xmlschema.validators import Xsd11ComplexType, XsdElement, XsdGroup
import xml.etree.ElementTree as ET
from lxml import etree
from pprint import pprint
from pathlib import Path

# Hardcoded file paths
XSD_FILE = '../xmlConverter/spase-latest.xsd'
XML_FILE = '../xmlConverter/cleanedXML.xml'

validResourceTypes = ['spase:Catalog', 'spase:DisplayData', 'spase:NumericalData',
                            'spase:Granule', 'spase:Instrument', 'spase:Observatory',
                            'spase:Person', 'spase:Registry', 'spase:Repository',
                            'spase:Service', 'spase:Annotation', 'spase:Document',
                            'spase:Software', 'spase:Collection', 'spase:Model',
                            'spase:ModelRun', 'spase:DisplayOutput', 'spase:NumericalOutput']

schema = xmlschema.XMLSchema11(XSD_FILE)
namespaces = {"spase": "http://www.spase-group.org/data/schema", 'xsd': 'http://www.w3.org/2001/XMLSchema'}
#print(schema)
data, errors = schema.to_dict(XML_FILE, validation='lax')
# Print any errors to understand why it failed
#for err in errors:
    #print(f"Error: {err.reason}")
# The 'data' dictionary will contain the elements that were successfully matched
#pprint(data, sort_dicts=False)
for ResourceType in validResourceTypes:
    #print(ResourceType)
    cleanedResourceType = data.get(ResourceType.replace("spase:", ""), 0)
    if cleanedResourceType != 0:
        #print(f"ResourceType is {ResourceType}")
        instanceResourceType = ResourceType
        # also need to get ResourceID for output filepath
        #print(cleanedResourceType[0]["ResourceID"])
        if cleanedResourceType[0]["ResourceID"]:
            ResourceID = cleanedResourceType[0]["ResourceID"]
# set output file path for final XML
if ResourceID:
    # 1. Get the absolute path of the directory where THIS python file lives
    script_dir = os.path.dirname(os.path.abspath(__file__))

    # 2. Hard-anchor the output directory to the 'convertedXMLs' folder next to it
    # This forces it into /usr/src/app/packages/xmlConverter/convertedXMLs/ 
    output_dir = os.path.join(script_dir, "convertedXMLs")

    # Ensure the folder exists so Python doesn't throw an error when saving
    os.makedirs(output_dir, exist_ok=True)

    OUTPUT_FILE = os.path.join(output_dir, f"{ResourceID.replace('spase://', '')}.xml")
    #OUTPUT_FILE = f'/xmlConverter/convertedXMLs/{ResourceID.replace("spase://", "")}.xml'
# raise error if ResourceID not found
else:
    raise ValueError("Couldn't extract ResourceID from generated XML")


def parse_xsd_sequence():
    """
    Parse the XSD file and extract the element sequence and required elements.
    Returns a dict mapping parent elements to ordered child elements.
    """
    structure = {}

    def extract_sequence(xsd_type, choices:list=None, choiceIndex:int=None):
        sequence = []
        required = []
        choiceFound = False

        #if hasattr(xsd_type, 'content'):
        #   print(f"{xsd_type} has content: {xsd_type.content}")
        if hasattr(xsd_type, 'content') and hasattr(xsd_type.content, 'model'):
            #print(f"{xsd_type} has model and is type {type(xsd_type)}")
            #if hasattr(group, 'content') and hasattr(xsd_type.content, 'choice'):
            #for child in xsd_type.content.model == 'choice':
            #   print(str(child) + " has choice")
            #if isinstance(xsd_type, XsdGroup) and xsd_type.model == 'choice':
            #if xsd_type.content.model == 'choice':
                #for child in xsd_type.content:
                #   print(str(child) + " has choice")
            if xsd_type.content.model == 'sequence':
                for child in xsd_type.content:
                    #print(str(child) + " has sequence")
                    if hasattr(child, 'name') and child.name:
                        #print(f"Adding to sequence")
                        sequence.append(child.name)
                        if child.min_occurs > 0:
                            required.append(child.name)
                    elif "model='choice'" in str(child):
                        # find out which choice object it is and add children elts to them
                        #print("This choice group has elements " + str(choices[choiceIndex]))
                        sequence.append(choices[choiceIndex])
                        choiceFound = True
                        
        #print("Sequence is " + str(sequence))
        #print("Required is " + str(required))
        return sequence, required, choiceFound
    

    choiceChildren = []
    choices = schema.root.findall('.//xsd:choice', namespaces)

    # get all xsd:choice items along with their sub-elts
    #tree = etree.parse(XSD_FILE)
    # Find a specific element using XPath
    #choices = tree.xpath('.//xsd:choice', namespaces=namespaces)

    #print(f"Choices are {choices}")
    for choice in choices:
        #print(f"{choice} has sub-elements:")
        #address = hex(id(choice))
        #choiceDict[index] = []

        # Get its full path in the XSD document
        #full_path = tree.getpath(choice)
        #print("Found choice path: " + full_path)

        #print(f"Tracking choice with ID: {address}")
        #for child in choice:
            #print(child)
            #choiceDict[index].append(hex(id(child)))
        # Map elements to this choice
        elements_in_choice = [("{http://www.spase-group.org/data/schema}" + child.get('name')) for child in choice]
        #print(f"Elements: {elements_in_choice}")
        choiceChildren.append(elements_in_choice)
    #print("ChoiceDict is:")
    #pprint(choiceDict)

    """complex_type = schema.elements["Spase"].type # only Spase
    # content is a list of particles (elements, choices, sequences)
    sequence = complex_type.content
    print(sequence)

    # Iterate through sequence items to add the choices
    for particle in sequence:
        seq, req = extract_sequence(particle, choiceDict)
        structure[particle.name] = {
            'sequence': seq,
            'required': req
        }"""

    """def print_group_structure(group, level=0):
        indent = "  " * level
        # Iterate over particles (elements, subgroups, choices, sequences)
        for child in group.iter_components():
            # Check if the child is an element or another nested group
            if isinstance(child, XsdElement):
                print(f"{indent}Element: {child.name}")
            elif isinstance(child, XsdGroup):
                print(f"{indent}Nested Group: {child.model}")
                # Recursive call for nested groups
                #print_group_structure(child, level + 1)
        for particle in group.model:
            #print(particle)
            if isinstance(particle, XsdGroup):
                print(f"{indent}Group Type: {particle.model_group}")
                # Recursive call for nested groups
                print_group_structure(particle, level + 1)
            else:
                # It's an XsdElement or XsdAnyElement
                print(f"{indent}Element: {particle.name}")

    # Find all XsdGroups in the schema
    for group in schema.iter_components(XsdGroup):
        print(f"Group found: {group} with items: {group.items}")
        # Iterate through (children) of the group
        print_group_structure(group)
        for child in group.iter_components():
            # Check if the child is an element or another nested group
            if isinstance(child, XsdElement):
                print(f"  Element: {child.name}")
            elif isinstance(child, XsdGroup):
                print(f"  Nested Group: {child.model}")
            # Check if the particle is a complex type
            if isinstance(child, Xsd11ComplexType):
                print(f" - Found complexType: {child.name}")"""

    #pprint(schema.findall('Spase/*', namespaces)) # returns null
    # semi-working attempt
    choiceIndex = 0
    for xsd_component in schema.iter_globals():
        #print(xsd_component)
        if "Xsd11ComplexType" in str(xsd_component):
        #if xsd_component.is_complex():
            #print(xsd_component)
            # filter list down to only current ResourceType
            """if ((xsd_component.prefixed_name in validResourceTypes) and 
                (xsd_component.prefixed_name != instanceResourceType)):
                continue"""
            #print(xsd_component.prefixed_name)
            seq, req, choiceFound = extract_sequence(xsd_component, choiceChildren, choiceIndex)
            if choiceFound:
                choiceIndex += 1
            structure[xsd_component.name] = {
                'sequence': seq,
                'required': req
            }
    return structure


def reorder_and_check(xml_path, xsd_structure):
    # Define the namespace URI
    NAMESPACE_URI = "http://www.spase-group.org/data/schema"
    # Register the namespace with a desired prefix
    ET.register_namespace("", NAMESPACE_URI)
    parser = etree.XMLParser(remove_blank_text=True)
    tree = ET.parse(xml_path, parser)
    root = tree.getroot()
    #pprint(ET.tostring(root, encoding='utf-8'))

    missing_elements = []
    misordered_elements = []

    def process_element(elem, expected_structure):
        #print(elem.tag + " is root")
        if elem.tag not in expected_structure:
            #print(f"{elem.tag} not in expectedStructure")
            return

        expected_seq = expected_structure[elem.tag]['sequence']
        # manually override expected structure to include ResourceType child
        """if "Spase" in elem.tag:
            resourceTypeOverride = f"{{http://www.spase-group.org/data/schema}}{instanceResourceType.replace("spase:", "")}"
            if resourceTypeOverride not in expected_seq:
                expected_seq.append(resourceTypeOverride)"""
        # perform check to see if choice elt found in this sequence
        type_names = {type(item).__name__ for item in expected_seq}
        if 'list' in type_names:
            #print("Choice was found in this elt.")
            choiceFound = True
        else:
            choiceFound = False
        #print("The expectedSeq is " + str(expected_seq))
        #required = expected_structure[elem.tag]['required']
        children = list(elem)
        child_map = {}

        #child_map = {child.tag: child for child in children}
        for child in children:
            # if only one instance of elt exists
            if child_map.get(child.tag, 0) == 0:
                child_map[child.tag] = child
            # if multiple instances of elt exist (e.g. RevisionHistory, Contact, etc.)
            else:
                if isinstance(child_map[child.tag], list):
                    child_map[child.tag] = child_map[child.tag] + [child]
                else:
                    child_map[child.tag] = [child_map[child.tag]] + [child]
                #print(f"ChildMap[{child.tag}] is {child_map[child.tag]}")
        #pprint(child_map, sort_dicts=False)
        present_tags = [child.tag for child in children]

        # Check missing required elements
        """for req in required:
            if req not in present_tags:
                missing_elements.append(f"{elem.tag}/{req}")"""

        # Check order of present elements
        current_order = []
        correct_order = []

        for tag in present_tags:
            if tag in expected_seq:
                current_order.append(tag)
            elif choiceFound:
                for seq in expected_seq:
                    if isinstance(seq, list):
                        if tag in seq:
                            current_order.append(tag)
        for tag in expected_seq:
            if tag in present_tags:
                #print(f"Adding {tag} to correctOrder")
                correct_order.append(tag)
            elif choiceFound:
                if isinstance(tag, list):
                    for choice in tag:
                        if choice in present_tags:
                            #print(f"Adding {choice} to correctOrder")
                            correct_order.append(choice)
        #correct_order = [tag for tag in expected_seq if tag in present_tags]
        #current_order = [tag for tag in present_tags if tag in expected_seq]
        if correct_order != current_order:
            #print("XML is misordered")
            misordered_elements.append(f"{elem.tag}: {current_order} -> {correct_order}")

        # Reorder children
        new_children = []
        for tag in correct_order:
            if tag in child_map:
                # if multiple objects with same name, append each unique instance
                if isinstance(child_map[tag], list):
                    #print(f"Multiple instances found for {tag}")
                    for each in child_map[tag]:
                        #print(f"Adding {each} to newChildren")
                        new_children.append(each)
                # only appending one of possibly multiple repeatable elts
                else:
                    #print(f"Only one instance found for {tag}")
                    new_children.append(child_map[tag])

        # Replace children in correct order
        for child in children:
            #print(f"Removing {child} from old tree.")
            elem.remove(child)
        for child in new_children:
            #print(f"Adding {child} to corrected tree.")
            elem.append(child)

        # Recursively process children
        for child in elem:
            #print(f"root is {child}")
            process_element(child, expected_structure)

    process_element(root, xsd_structure)
    #return tree, missing_elements, misordered_elements
    return root, missing_elements, misordered_elements


def main():
    print(f"Reading XSD from: {XSD_FILE}")
    xsd_structure = parse_xsd_sequence()
    #pprint(xsd_structure, sort_dicts=False)

    print(f"Processing XML: {XML_FILE}")
    corrected_tree, missing, misordered = reorder_and_check(XML_FILE, xsd_structure)

    # Save corrected XML
    #corrected_tree.write(OUTPUT_FILE, encoding="utf-8", xml_declaration=True)
    file_path = Path(OUTPUT_FILE)

    # Create the parent directories if they don't exist
    file_path.parent.mkdir(parents=True, exist_ok=True)

    # Open and write to the file (creates the file if missing)
    with file_path.open("wb") as f:
        update = etree.tostring(corrected_tree, pretty_print=True, encoding="UTF-8", xml_declaration=True)
        f.write(update)


    #f = open(OUTPUT_FILE, "wb")
    #update = etree.tostring(corrected_tree, pretty_print=True, encoding="UTF-8", xml_declaration=True)
    #f.write(update)
    #f.close()
    print(f"\n✅ Corrected XML written to: {OUTPUT_FILE}\n")

    # Report
    """if missing:
        print("❌ Missing required elements:")
        for el in missing:
            print(f"  - {el}")
    else:
        print("✅ No missing required elements found.")"""

    if misordered:
        print("\n🔀 Misordered elements:")
        for el in misordered:
            print(f"  - {el}")
    else:
        print("✅ No misordered elements found.")

# allow CL input
if __name__ == "__main__":
    #from sys import argv

    # example command: `venv/bin/python reorderXML.py /usr/src/app/cleanedXML.xml`
    #main(argv[1])
    main()
